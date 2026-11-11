import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

// Real HTTP clients with independent cookie jars. HTTPS accepts only the local
// Wrangler test certificate; production transport settings are not modified.
export function client(getOrigin) {
  let jar = "";
  return {
    get cookie() { return jar; },
    async send(path, method = "GET", data, overrides = {}) {
      const origin = getOrigin();
      const headers = { ...(method === "GET" ? {} : { Origin: origin }), ...overrides };
      if (!("Cookie" in headers) && jar) headers.Cookie = jar;
      let body;
      if (data !== undefined) {
        body = typeof data === "string" ? data : JSON.stringify(data);
        headers["Content-Length"] = Buffer.byteLength(body);
        if (!("Content-Type" in headers)) headers["Content-Type"] = "application/json";
      }
      for (const key of Object.keys(headers)) if (headers[key] === null) delete headers[key];
      const response = await new Promise((resolve, reject) => {
        const send = origin.startsWith("https:") ? httpsRequest : httpRequest;
        const req = send(`${origin}${path}`, { method, headers, rejectUnauthorized: false }, (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("error", reject);
          res.on("end", () => resolve(new Response(Buffer.concat(chunks), {
            status: res.statusCode,
            headers: Object.fromEntries(Object.entries(res.headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(", ") : value])),
          })));
        });
        req.on("error", reject);
        req.end(body);
      });
      const setCookie = response.headers.get("Set-Cookie");
      if (setCookie) jar = setCookie.split(";")[0];
      assert.match(response.headers.get("Content-Type"), /application\/json/);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      return { status: response.status, body: await response.json(), headers: response.headers };
    },
  };
}


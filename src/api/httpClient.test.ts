import { expect, it, vi } from "vitest";
import { HttpClient, HttpError } from "./httpClient";

const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });

it("sends JSON and same-origin cookies without caching or following redirects", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ family: { id: "family" }, code: "secret" }, 201));
  const client = new HttpClient(fetcher);
  expect(await client.request("/api/families", { method: "POST", body: {} })).toEqual({ family: { id: "family" }, code: "secret" });
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/families", expect.objectContaining({
    method: "POST", body: "{}", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  }));
});

it("reads JSON without a request body", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ expenses: [] }));
  expect(await new HttpClient(fetcher).request("/api/expenses")).toEqual({ expenses: [] });
  expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "GET", body: undefined, headers: { Accept: "application/json" } });
});

it.each([
  [401, "GET", "/api/session", "unauthorized"],
  [401, "POST", "/api/session", "invalid_code"],
  [401, "POST", "/api/expenses", "unauthorized"],
  [429, "POST", "/api/session", "rate_limited"],
  [409, "PUT", "/api/expenses/id", "conflict"],
  [503, "GET", "/api/session", "unavailable"],
  [403, "DELETE", "/api/session", "request_failed"],
  [404, "PUT", "/api/expenses/id", "request_failed"],
] as const)("classifies %s %s %s as %s", async (status, method, path, kind) => {
  const payload = { error: "server_error", expense: { id: "latest" } };
  const client = new HttpClient(vi.fn<typeof fetch>().mockResolvedValue(json(payload, status, { "Retry-After": "60" })));
  await expect(client.request(path, { method })).rejects.toMatchObject({ name: "HttpError", kind, status, payload, retryAfter: "60" });
});

it("does not retry an uncertain write or expose its credentials", async () => {
  const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("secret"));
  await expect(new HttpClient(fetcher).request("/api/session", { method: "POST", body: { code: "secret" } })).rejects.toEqual(new HttpError("unavailable"));
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  new Response("{broken", { headers: { "Content-Type": "application/json" } }),
  new Response("<html>Oops</html>", { headers: { "Content-Type": "text/html" } }),
])("rejects malformed successful responses", async (response) => {
  await expect(new HttpClient(vi.fn<typeof fetch>().mockResolvedValue(response)).request("/api/session")).rejects.toMatchObject({ kind: "invalid_response", status: 200 });
});

it("classifies non-JSON gateway failures by HTTP status", async () => {
  const client = new HttpClient(vi.fn<typeof fetch>().mockResolvedValue(new Response("Bad gateway", { status: 502 })));
  await expect(client.request("/api/session")).rejects.toMatchObject({ kind: "unavailable", status: 502 });
});

it("preserves explicit cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  const error = new DOMException("Aborted", "AbortError");
  const client = new HttpClient(vi.fn<typeof fetch>().mockRejectedValue(error));
  await expect(client.request("/api/session", { signal: controller.signal })).rejects.toBe(error);
});

it.each(["https://other.test/api/session", "//other.test/api/session", "/api/../session", "/api/%2e%2e/session", "/api/\\other", "/api/session?code=secret"])("rejects paths outside the API contract: %s", async (path) => {
  const fetcher = vi.fn<typeof fetch>();
  await expect(new HttpClient(fetcher).request(path)).rejects.toBeInstanceOf(TypeError);
  expect(fetcher).not.toHaveBeenCalled();
});

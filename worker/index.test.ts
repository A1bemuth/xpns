import { describe, expect, it, vi } from "vitest";
import worker from "./index";

describe("health check failures", () => {
  it.each(["prepare", "query"])("hides internal details when D1 fails at %s", async (stage) => {
    const failure = new Error("D1 internal details: private database path");
    const first = vi.fn().mockRejectedValue(failure);
    const prepare = vi.fn(() => {
      if (stage === "prepare") throw failure;
      return { first };
    });
    const env = { DB: { prepare } } as unknown as Env;

    const response = await worker.fetch(new Request("http://localhost/api/health"), env);

    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ status: "error", database: "unavailable" });
    expect(prepare).toHaveBeenCalledWith("SELECT 1");
    if (stage === "query") expect(first).toHaveBeenCalledOnce();
  });
});

describe("auth infrastructure failures", () => {
  it.each([
    ["POST", "/api/families", {}],
    ["POST", "/api/session", { code: "VMESTE-0000-0000-0000-0000-0000-0000-0000-0000" }],
    ["GET", "/api/session", undefined],
    ["GET", "/api/expenses", undefined],
    ["POST", "/api/expenses", {}],
    ["PUT", "/api/expenses/test-id", {}],
    ["DELETE", "/api/session", undefined],
  ] as const)("returns a generic JSON error for %s %s", async (method, path, body) => {
    const env = { DB: { prepare: vi.fn(() => { throw new Error("private D1 details"); }) } } as unknown as Env;
    const response = await worker.fetch(new Request(`https://example.test${path}`, {
      method,
      headers: { Origin: "https://example.test", "Content-Type": "application/json", Cookie: `vmeste_session=${"a".repeat(64)}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.has("Set-Cookie")).toBe(false);
  });
});

it.each([["GET", "/api/families"], ["PUT", "/api/session"], ["constructor", "/api/session"]])(
  "returns the existing JSON 404 for unsupported %s %s", async (method, path) => {
    const env = { DB: {} } as Env;
    const response = await worker.fetch(new Request(`http://localhost${path}`, { method }), env);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
  },
);

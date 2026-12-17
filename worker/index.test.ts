import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("health check failures", () => {
  it.each(["prepare", "query"])("hides internal details when D1 fails at %s", async (stage) => {
    const failure = new Error("D1 internal details: private database path");
    const first = vi.fn().mockRejectedValue(failure);
    const prepare = vi.fn(() => {
      if (stage === "prepare") throw failure;
      return { first };
    });
    const env = { DB: { prepare } } as unknown as Env;

    const response = await worker.fetch(new Request("http://localhost/api/health?token=private-token"), env);

    expect(response.status).toBe(503);
    expect(console.error).toHaveBeenCalledExactlyOnceWith({
      event: "api_server_error", method: "GET",
      route: "/api/health", status: 503,
    });
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ status: "error", database: "unavailable" });
    expect(prepare).toHaveBeenCalledWith("SELECT 1");
    if (stage === "query") expect(first).toHaveBeenCalledOnce();
  });
});

describe("auth infrastructure failures", () => {
  it.each([
    ["POST", "/api/groups", {}],
    ["POST", "/api/session", { code: "XPNS-0000-0000-0000-0000-0000-0000-0000-0000" }],
    ["GET", "/api/session", undefined],
    ["GET", "/api/expenses", undefined],
    ["POST", "/api/expenses", {}],
    ["POST", "/api/expenses/import", {}],
    ["PUT", "/api/expenses/test-id", {}],
    ["DELETE", "/api/session", undefined],
    ["DELETE", "/api/expenses/private-id", {}],
  ] as const)("returns a generic JSON error for %s %s", async (method, path, body) => {
    const env = { DB: { prepare: vi.fn(() => { throw new Error("private D1 details"); }) } } as unknown as Env;
    const response = await worker.fetch(new Request(`https://example.test${path}`, {
      method,
      headers: { Origin: "https://example.test", "Content-Type": "application/json", Cookie: `xpns_session=${"a".repeat(64)}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(console.error).toHaveBeenCalledExactlyOnceWith({
      event: "api_server_error", method,
      route: path.startsWith("/api/expenses/") && method !== "POST" ? "/api/expenses/:id" : path, status: 503,
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.has("Set-Cookie")).toBe(false);
  });
});

it.each([["GET", "/api/groups"], ["PUT", "/api/session"], ["constructor", "/api/session"]])(
  "returns the existing JSON 404 for unsupported %s %s", async (method, path) => {
    const env = { DB: {} } as Env;
    const response = await worker.fetch(new Request(`http://localhost${path}`, { method }), env);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
  },
);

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

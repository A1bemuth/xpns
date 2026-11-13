import { describe, expect, it, vi } from "vitest";
import { HttpClient } from "../api/httpClient";
import { createServerRuntime, StaleSessionError } from "./createServerRuntime";
const code = "XPNS-1234-ABCD-5678-EF01-2345-6789-ABCD-EF01";
const session = { group: { id: "group", currency: "VND", timeZone: "Asia/Ho_Chi_Minh", createdAt: "2026-01-01" }, session: { expiresAt: "2027-01-01" } };
const item = { id: "a", amount: 100, description: "old", category: "other" as const, date: "2026-11-11", version: 1, createdAt: "2026-11-11" };
const draft = { ...item, amount: "100" };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function setup(responses: Response[]) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => responses.shift()!);
  return { fetcher, client: new HttpClient(fetcher) };
}
const settle = async (runtime: Awaited<ReturnType<typeof createServerRuntime>>) => {
  await runtime.lifecycle!.retry();
};
describe("server runtime", () => {
  it("restores before reading; anonymous sessions never read expenses", async () => {
    const { client, fetcher } = setup([response({}, 401)]);
    const runtime = await createServerRuntime(client);
    expect(runtime.lifecycle!.getState().status).toBe("anonymous");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const restored = setup([response(session), response({ expenses: [item] })]);
    const active = await createServerRuntime(restored.client);
    expect(active.snapshot.expenses).toEqual([item]);
    expect(restored.fetcher.mock.calls.map(call => call[0])).toEqual(["/api/session", "/api/expenses"]);
  });
  it.each([undefined, code])("confirms entry then retries only failed history (%s)", async input => {
    const { client, fetcher } = setup([response({}, 401), response({ ...session, code }), response({}, 503)]);
    const runtime = await createServerRuntime(client);
    await (input === undefined ? runtime.access.create("ABC234") : runtime.access.enter(input));
    await settle(runtime);
    expect(runtime.snapshot).toMatchObject({ session: true, expenses: [], code: input ? null : code });
    expect(runtime.lifecycle!.getState().status).toBe("error");
    fetcher.mockResolvedValue(response({ expenses: [item] }));
    await settle(runtime);
    expect(runtime.snapshot.expenses).toEqual([item]);
    expect(fetcher.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(1);
  });
  it("keeps session on failed logout and clears on confirmed logout", async () => {
    const { client } = setup([response(session), response({ expenses: [item] }), response({}, 503), response({ ok: true })]);
    const runtime = await createServerRuntime(client);
    await expect(runtime.access.leave()).rejects.toThrow();
    expect(runtime.snapshot.session).toBe(true);
    await runtime.access.leave();
    expect(runtime.snapshot).toMatchObject({ session: false, expenses: [], code: null });
  });
  it.each(["GET", "POST", "PUT", "DELETE"])("rejects delayed %s success and 401 from a previous generation", async method => {
    for (const status of [200, 401]) {
      const { client, fetcher } = setup([response(session), response({ expenses: [item] })]);
      const runtime = await createServerRuntime(client);
      const old = runtime.repository;
      let release!: (value: Response) => void;
      fetcher.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
      const pending = method === "GET" ? old.read() : method === "POST" ? old.save(draft, undefined, { operationId: "op" }) : method === "PUT" ? old.save(draft, item) : old.remove(item);
      const rejected = expect(pending).rejects.toBeInstanceOf(StaleSessionError);
      fetcher.mockResolvedValueOnce(response(session)).mockResolvedValueOnce(response({ expenses: [] }));
      await (code === undefined ? runtime.access.create("ABC234") : runtime.access.enter(code));
      await settle(runtime);
      release(response(method === "GET" ? { expenses: [item] } : method === "DELETE" ? { deleted: true } : { expense: item }, status));
      await rejected;
      expect(runtime.snapshot).toMatchObject({ session: true, expenses: [] });
      expect(runtime.lifecycle!.getState().status).toBe("ready");
    }
  });
  it("expires centrally when refresh after confirmed POST returns 401", async () => {
    const { client } = setup([response(session), response({ expenses: [] }), response({ expense: item }), response({}, 401)]);
    const runtime = await createServerRuntime(client);
    await expect(runtime.repository.save(draft, undefined, { operationId: "op" })).rejects.toBeInstanceOf(StaleSessionError);
    expect(runtime.lifecycle!.getState()).toMatchObject({ status: "anonymous", message: "Сессия завершилась. Войдите снова" });
    expect(runtime.snapshot.session).toBe(false);
  });
  it("confirmed absence during logout ends the session", async () => {
    const { client } = setup([response(session), response({ expenses: [item] }), response({}, 401)]);
    const runtime = await createServerRuntime(client);
    await expect(runtime.access.leave()).rejects.toBeInstanceOf(StaleSessionError);
    expect(runtime.snapshot).toEqual({ schema: 1, expenses: [], code: null, session: false });
  });
  it("an old post-save refresh cannot expire a new session", async () => {
    const { client, fetcher } = setup([response(session), response({ expenses: [item] })]);
    const runtime = await createServerRuntime(client);
    let release!: (value: Response) => void;
    fetcher.mockResolvedValueOnce(response({ expense: item }))
      .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = runtime.repository.save(draft, undefined, { operationId: "op" });
    const rejected = expect(pending).rejects.toBeInstanceOf(StaleSessionError);
    await vi.waitFor(() => expect(release).toBeDefined());
    fetcher.mockResolvedValueOnce(response(session)).mockResolvedValueOnce(response({ expenses: [] }));
    await (code === undefined ? runtime.access.create("ABC234") : runtime.access.enter(code));
    await settle(runtime);
    release(response({}, 401));
    await rejected;
    expect(runtime.lifecycle!.getState().status).toBe("ready");
    expect(runtime.snapshot).toMatchObject({ session: true, expenses: [] });
  });
  it("disposal invalidates requests and releases subscriptions", async () => {
    const { client, fetcher } = setup([response(session), response({ expenses: [] })]);
    const runtime = await createServerRuntime(client);
    const listener = vi.fn();
    const unsubscribe = runtime.lifecycle!.subscribe(listener);
    unsubscribe();
    let release!: (value: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = runtime.repository.read();
    const rejected = expect(pending).rejects.toBeInstanceOf(StaleSessionError);
    runtime.lifecycle!.dispose();
    release(response({ expenses: [item] }));
    await rejected;
    await runtime.lifecycle!.retry();
    expect(listener).not.toHaveBeenCalled();
    expect(runtime.snapshot.session).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import { HttpClient, HttpError } from "../api/httpClient";
import type { Draft, Expense, Snapshot } from "../model";
import { ConflictError } from "../repository";
import { ServerBudgetRepository } from "./serverBudgetRepository";

const first: Expense = {
  id: "expense-1", amount: 100, description: "Coffee", category: "cafe",
  date: "2026-11-11", version: 1, createdAt: "2026-11-11T10:00:00.000Z",
};
const draft: Draft = { amount: "100", description: " Coffee ", category: "cafe", date: first.date };
const options = { operationId: "operation-1" };
const initial: Snapshot = { schema: 1, code: null, session: true, expenses: [first] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Retry-After": "10" },
});
function setup(snapshot = initial) {
  const fetcher = vi.fn<typeof fetch>();
  return { fetcher, repo: new ServerBudgetRepository(new HttpClient(fetcher), snapshot) };
}
const invalid = { kind: "invalid_response" };

it("reads history, preserves access fields and provides a no-op subscription", async () => {
  const { repo, fetcher } = setup({ ...initial, code: "known-code" });
  fetcher.mockResolvedValue(json({ expenses: [] }));
  const listener = vi.fn();
  repo.subscribe(listener)();
  expect(await repo.read()).toEqual({ ...initial, code: "known-code", expenses: [] });
  expect(fetcher).toHaveBeenCalledWith("/api/expenses", expect.objectContaining({ method: "GET", credentials: "same-origin" }));
  expect(listener).not.toHaveBeenCalled();
});

it("sends exact CRUD bodies and updates PUT/DELETE snapshots without another GET", async () => {
  const { repo, fetcher } = setup({ ...initial, expenses: [] });
  fetcher.mockResolvedValueOnce(json({ expense: first }, 201)).mockResolvedValueOnce(json({ expenses: [first] }));
  expect(await repo.save(draft, undefined, options)).toEqual({ expense: first, snapshot: initial });
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({ ...draft, amount: 100, description: "Coffee", ...options });
  const updated = { ...first, amount: 200, version: 2 };
  fetcher.mockResolvedValueOnce(json({ expense: updated }));
  expect((await repo.save({ ...draft, amount: "200" }, first, options)).snapshot.expenses).toEqual([updated]);
  expect(fetcher.mock.calls[2][0]).toBe("/api/expenses/expense-1");
  expect(fetcher.mock.calls[2][1]!.method).toBe("PUT");
  expect(JSON.parse(fetcher.mock.calls[2][1]!.body as string)).toEqual({ ...draft, amount: 200, description: "Coffee", version: 1 });
  fetcher.mockResolvedValueOnce(json({ deleted: true }));
  expect((await repo.remove(updated)).expenses).toEqual([]);
  expect(fetcher.mock.calls[3][1]).toMatchObject({ method: "DELETE", body: '{"version":2}' });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it.each([undefined, "", "has space", "a/b", "a".repeat(129)])("rejects invalid creation key %s before HTTP", async (operationId) => {
  const { repo, fetcher } = setup();
  await expect(repo.save(draft, undefined, operationId === undefined ? undefined : { operationId })).rejects.toThrow(TypeError);
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects an invalid draft before HTTP", async () => {
  const { repo, fetcher } = setup();
  await expect(repo.save({ ...draft, amount: "0" }, undefined, options)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});

const badExpenses = [null, {}, { ...first, id: "" }, { ...first, id: "../session" },
  { ...first, category: "unknown" }, { ...first, date: "2026-02-30" },
  { ...first, amount: "100" }, { ...first, amount: 0 }, { ...first, amount: 1.5 },
  { ...first, amount: 1e12 }, { ...first, version: 0 }, { ...first, version: 1.5 },
  { ...first, version: Number.MAX_SAFE_INTEGER + 1 }, { ...first, description: null },
  { ...first, description: "a".repeat(141) }, { ...first, createdAt: "bad" }];
it.each(badExpenses)("validates records from reads, saves and conflicts: %j", async (record) => {
  const { repo, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ expenses: [record] }));
  await expect(repo.read()).rejects.toMatchObject(invalid);
  fetcher.mockResolvedValueOnce(json({ expense: record }));
  await expect(repo.save(draft, undefined, options)).rejects.toMatchObject(invalid);
  fetcher.mockResolvedValueOnce(json({ expense: record }));
  await expect(repo.save(draft, first)).rejects.toMatchObject(invalid);
  fetcher.mockResolvedValueOnce(json({ error: "version_conflict", expense: record }, 409));
  await expect(repo.remove(first)).rejects.toMatchObject(invalid);
});
it.each([null, [], {}, { expenses: {} }, { expenses: [first, first] }])("rejects malformed history %j", async (body) => {
  const { repo, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json(body));
  await expect(repo.read()).rejects.toMatchObject(invalid);
});
it.each([null, {}, { deleted: false }, { deleted: "true" }])("validates DELETE confirmation %j", async (body) => {
  const { repo, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json(body));
  await expect(repo.remove(first)).rejects.toMatchObject(invalid);
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockRejectedValueOnce(new Error("offline"));
  expect((await repo.save(draft, undefined, options)).snapshot).toEqual(initial);
});

describe.each(["PUT", "DELETE"] as const)("%s errors", (method) => {
  const act = (repo: ServerBudgetRepository) => method === "PUT" ? repo.save(draft, first) : repo.remove(first);
  it("maps version conflicts and missing records", async () => {
    const { repo, fetcher } = setup();
    const latest = { ...first, version: 2 };
    fetcher.mockResolvedValueOnce(json({ error: "version_conflict", expense: latest }, 409));
    await expect(act(repo)).rejects.toEqual(new ConflictError(latest));
    fetcher.mockResolvedValueOnce(json({ error: "not_found" }, 404));
    await expect(act(repo)).rejects.toEqual(new ConflictError());
  });
  it("rejects a response about a different expense", async () => {
    const { repo, fetcher } = setup();
    fetcher.mockResolvedValueOnce(json({ error: "version_conflict", expense: { ...first, id: "another" } }, 409));
    await expect(act(repo)).rejects.toMatchObject(invalid);
  });
});

describe.each(["GET", "POST", "PUT", "DELETE"])("%s transport failures", (method) => {
  it.each([[401, "unauthorized"], [429, "rate_limited"], [500, "unavailable"], [503, "unavailable"], [400, "request_failed"], [409, "conflict"], [0, "unavailable"]])("preserves %s as %s without retry", async (status, kind) => {
    const { repo, fetcher } = setup();
    if (status === 0) fetcher.mockRejectedValueOnce(new Error("offline"));
    else fetcher.mockResolvedValueOnce(json({ error: "operation_conflict" }, Number(status)));
    const result = method === "GET" ? repo.read() : method === "DELETE" ? repo.remove(first)
      : repo.save(draft, method === "PUT" ? first : undefined, options);
    await expect(result).rejects.toBeInstanceOf(HttpError);
    await expect(result).rejects.toMatchObject({ kind, ...(status ? { status } : {}) });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

it("retries a lost POST response using the caller's same key and data", async () => {
  const { repo, fetcher } = setup({ ...initial, expenses: [] });
  fetcher.mockRejectedValueOnce(new Error("response lost"));
  await expect(repo.save(draft, undefined, options)).rejects.toMatchObject({ kind: "unavailable" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(json({ expense: first }, 201)).mockResolvedValueOnce(json({ expenses: [first] }));
  expect((await repo.save(draft, undefined, options)).snapshot.expenses).toEqual([first]);
  expect(fetcher.mock.calls[0]).toEqual(fetcher.mock.calls[1]);
});
it.each([false, true])("POST replay follows current history after deletion=%s", async (deleted) => {
  const { repo, fetcher } = setup();
  const latest = { ...first, amount: 200, version: 2 };
  fetcher.mockResolvedValueOnce(json(deleted ? { deleted: true } : { expense: latest }));
  if (deleted) await repo.remove(first);
  else await repo.save({ ...draft, amount: "200" }, first);
  const expenses = deleted ? [] : [latest];
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockResolvedValueOnce(json({ expenses }));
  expect(await repo.save(draft, undefined, options)).toEqual({ expense: first, snapshot: { ...initial, expenses } });
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockRejectedValueOnce(new Error("offline"));
  const saved = await repo.save(draft, undefined, options);
  expect(saved.expense).toEqual(first);
  expect(saved.snapshot.expenses).toEqual(expenses);
  expect(saved.refreshError).toMatchObject({ kind: "unavailable" });
});
it.each([401, 429, 503, 200])("keeps last successful read when POST refresh fails with %s", async (status) => {
  const { repo, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ expenses: [] }));
  const previous = await repo.read();
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockResolvedValueOnce(json({}, status));
  const saved = await repo.save(draft, undefined, options);
  expect(saved.snapshot).toBe(previous);
  expect(saved.expense).toEqual(first);
  expect(saved.refreshError).toBeInstanceOf(HttpError);
});

function delayedResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

it.each(["PUT", "DELETE", "POST"] as const)("late GET cannot roll back confirmed %s or poison a later failed POST refresh", async method => {
  const { repo, fetcher } = setup();
  const delayed = delayedResponse();
  fetcher.mockReturnValueOnce(delayed.promise);
  const reading = repo.read();
  const updated = { ...first, description: "Updated", version: 2 };
  const expenses = method === "DELETE" ? [] : [updated];
  fetcher.mockResolvedValueOnce(json(method === "DELETE" ? { deleted: true } : { expense: updated }));
  if (method === "POST") fetcher.mockResolvedValueOnce(json({ expenses }));
  if (method === "DELETE") await repo.remove(first);
  else await repo.save(draft, method === "PUT" ? first : undefined, options);
  delayed.resolve(json({ expenses: [first] }));
  expect((await reading).expenses).toEqual(expenses);
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockRejectedValueOnce(new Error("offline"));
  const replay = await repo.save(draft, undefined, options);
  expect(replay.snapshot.expenses).toEqual(expenses);
  expect(replay.refreshError).toBeInstanceOf(HttpError);
});

it("keeps the newest read when responses arrive in reverse order", async () => {
  const { repo, fetcher } = setup();
  const delayed = delayedResponse();
  fetcher.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(json({ expenses: [] }));
  const old = repo.read();
  await repo.read();
  delayed.resolve(json({ expenses: [first] }));
  expect((await old).expenses).toEqual([]);
  fetcher.mockResolvedValueOnce(json({ expense: first })).mockRejectedValueOnce(new Error("offline"));
  expect((await repo.save(draft, undefined, options)).snapshot.expenses).toEqual([]);
});

it("POST starts a fresh GET even while a pre-write GET is pending", async () => {
  const { repo, fetcher } = setup({ ...initial, expenses: [] });
  const delayed = delayedResponse();
  fetcher.mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce(json({ expense: first }))
    .mockResolvedValueOnce(json({ expenses: [first] }));
  const old = repo.read();
  expect((await repo.save(draft, undefined, options)).snapshot.expenses).toEqual([first]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  delayed.resolve(json({ expenses: [] }));
  expect((await old).expenses).toEqual([first]);
});

describe("batch imports", () => {
  it("sends only the reviewed fields, validates the result and refreshes history once", async () => {
    const { repo, fetcher } = setup();
    const second = { ...first, id: "expense-2" };
    const withMetadata = { ...draft, merchant: "NOT SAVED", time: "09:50:00" };
    fetcher.mockResolvedValueOnce(json({ expenses: [first, second] }, 201))
      .mockResolvedValueOnce(json({ expenses: [second] }));
    const result = await repo.importExpenses([withMetadata, draft], options);
    const fields = { ...draft, amount: 100, description: "Coffee" };
    expect(fetcher.mock.calls[0][0]).toBe("/api/expenses/import");
    expect(fetcher.mock.calls[0][1]?.method).toBe("POST");
    expect(JSON.parse(fetcher.mock.calls[0][1]?.body as string)).toEqual({ ...options, expenses: [fields, fields] });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.expenses).toEqual([first, second]);
    expect(result.snapshot.expenses).toEqual([second]);
  });

  it("never partially submits an invalid batch", async () => {
    const { repo, fetcher } = setup();
    await expect(repo.importExpenses([], options)).rejects.toThrow();
    await expect(repo.importExpenses([draft, { ...draft, amount: "0" }], options)).rejects.toThrow();
    await expect(repo.importExpenses(Array(51).fill(draft), options)).rejects.toThrow();
    await expect(repo.importExpenses([draft], { operationId: "../" })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects mismatched confirmations, never retries a committed import for a refresh failure", async () => {
    const { repo, fetcher } = setup();
    for (const expenses of [[], [first, first], [{ ...first, description: "Wrong" }]]) {
      fetcher.mockResolvedValueOnce(json({ expenses }, 201));
      await expect(repo.importExpenses([draft], options)).rejects.toMatchObject(invalid);
    }
    fetcher.mockResolvedValueOnce(json({ expenses: [first] }, 201)).mockRejectedValueOnce(new Error("offline"));
    const saved = await repo.importExpenses([draft], options);
    expect(saved.expenses).toEqual([first]);
    expect(saved.refreshError?.kind).toBe("unavailable");
  });
});

import { describe, expect, it } from "vitest";
import { blankDraft, total } from "../model";
import { ConflictError } from "../repository";
import { LocalBudgetRepository, STORAGE_KEY } from "./localBudgetRepository";
describe("local repository", () => {
  const draft = {
    ...blankDraft(),
    amount: "1000000",
    description: "Тестовый расход",
  };
  it("persists login, code and CRUD across adapter instances", async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    const repo = new LocalBudgetRepository(storage);
    const before = total((await repo.read()).expenses);
    await repo.setSession(true);
    await repo.changeCode("XPNS-1234");
    const saved = await repo.save(draft);
    expect(total(saved.snapshot.expenses)).toBe(before + 1000000);
    const other = new LocalBudgetRepository(storage);
    expect((await other.read()).session).toBe(true);
    expect((await other.read()).code).toBe("XPNS-1234");
    const edited = await other.save(
      { ...draft, amount: "2000000" },
      saved.expense,
    );
    expect(edited.expense.version).toBe(2);
    expect(total((await repo.read()).expenses)).toBe(before + 2000000);
    expect(total((await repo.remove(edited.expense)).expenses)).toBe(before);
    await repo.setSession(false);
    expect((await other.read()).session).toBe(false);
    expect(data.has(STORAGE_KEY)).toBe(true);
  });
  it("rejects stale edits and deletions without overwriting", async () => {
    const repo = new LocalBudgetRepository();
    const first = (await repo.save(draft)).expense;
    const second = (await repo.save({ ...draft, amount: "2000000" }, first))
      .expense;
    await expect(repo.save(draft, first)).rejects.toThrow(ConflictError);
    await expect(repo.remove(first)).rejects.toThrow(ConflictError);
    expect(
      (await repo.read()).expenses.find((e) => e.id === first.id)?.amount,
    ).toBe(2000000);
    await repo.remove(second);
    await expect(repo.save(draft, second)).rejects.toThrow(ConflictError);
  });
  it("does not mutate the model on a failed storage write", async () => {
    const repo = new LocalBudgetRepository({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    const before = await repo.read();
    await expect(repo.save(draft)).rejects.toThrow("quota");
    expect(await repo.read()).toEqual(before);
    expect(draft.amount).toBe("1000000");
  });
  it("does not replace corrupt data", async () => {
    const repo = new LocalBudgetRepository({
      getItem: () => '{"schema":7}',
      setItem: () => {
        throw new Error("must not write");
      },
    });
    await expect(repo.read()).rejects.toThrow("Не удалось прочитать");
  });
});

it("only reacts to changes of this storage key and detaches its listener", () => {
  const storage = { getItem: () => null, setItem: () => {} };
  const events = new EventTarget();
  const repo = new LocalBudgetRepository(
    storage,
    undefined,
    events as unknown as Window,
  );
  let calls = 0;
  const unsubscribe = repo.subscribe(() => calls++);
  const dispatch = (key: string | null, storageArea = storage) =>
    events.dispatchEvent(
      Object.assign(new Event("storage"), { key, storageArea }),
    );
  dispatch("unrelated-key");
  dispatch(STORAGE_KEY, { ...storage });
  expect(calls).toBe(0);
  dispatch(STORAGE_KEY);
  dispatch(null);
  expect(calls).toBe(2);
  unsubscribe();
  dispatch(STORAGE_KEY);
  expect(calls).toBe(2);
});

it("accepts save options while retaining demo creation and edit behavior", async () => {
  const repo = new LocalBudgetRepository();
  const draft = { ...blankDraft(), amount: "100" };
  const options = { operationId: "demo-operation" };
  const first = await repo.save(draft, undefined, options);
  const second = await repo.save(draft, undefined, options);
  expect(second.expense.id).not.toBe(first.expense.id);
  const edited = await repo.save({ ...draft, amount: "200" }, first.expense, options);
  expect(edited.expense).toMatchObject({ id: first.expense.id, amount: 200, version: 2 });
});

it("commits a whole reviewed list in one write or none", async () => {
  let writes = 0;
  const demo = new LocalBudgetRepository({
    getItem: () => null,
    setItem: () => { writes++; },
  });
  const before = await demo.read();
  const draft = { ...blankDraft(), amount: "25000", description: " Ланч " };
  const options = { operationId: "demo-import" };
  await expect(demo.importExpenses([draft, blankDraft()], options)).rejects.toThrow();
  expect(writes).toBe(0);
  expect(await demo.read()).toBe(before);
  const saved = await demo.importExpenses([draft, draft], options);
  expect(writes).toBe(1);
  expect(saved.expenses[0].id).not.toBe(saved.expenses[1].id);
  expect(saved.expenses[0].description).toBe("Ланч");
  expect(saved.snapshot.expenses).toHaveLength(before.expenses.length + 2);
});

import {
  type Snapshot,
  type Expense,
  type Draft,
  seedSnapshot,
  validateDraft,
  isValidDate,
} from "./model";
export const STORAGE_KEY = "vmeste.budget.v1";
export class ConflictError extends Error {
  constructor(public latest?: Expense) {
    super("Запись уже изменена");
  }
}
export function isSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as Snapshot;
  return (
    s.schema === 1 &&
    typeof s.code === "string" &&
    s.code.length > 0 &&
    typeof s.session === "boolean" &&
    Array.isArray(s.expenses) &&
    s.expenses.every(
      (e) =>
        e &&
        typeof e.id === "string" &&
        typeof e.description === "string" &&
        typeof e.date === "string" &&
        isValidDate(e.date) &&
        typeof e.amount === "number" &&
        !validateDraft({ ...e, amount: String(e.amount) }) &&
        Number.isInteger(e.version) &&
        e.version > 0 &&
        typeof e.createdAt === "string",
    )
  );
}
/** Local-only adapter. A future server adapter can implement this boundary without changing expense views. */
export class BudgetRepository {
  private memory: Snapshot;
  readonly persistent: boolean;
  constructor(
    private storage?: Pick<Storage, "getItem" | "setItem">,
    initial = seedSnapshot(),
  ) {
    this.memory = initial;
    this.persistent = !!storage;
  }
  read(): Snapshot {
    if (!this.storage) return this.memory;
    const raw = this.storage.getItem(STORAGE_KEY);
    if (!raw) return this.memory;
    const parsed: unknown = JSON.parse(raw);
    if (!isSnapshot(parsed))
      throw new Error("Не удалось прочитать сохранённый бюджет.");
    return parsed;
  }
  private commit(next: Snapshot): Snapshot {
    this.storage?.setItem(STORAGE_KEY, JSON.stringify(next));
    this.memory = next;
    return next;
  }
  setSession(session: boolean) {
    return this.commit({ ...this.read(), session });
  }
  changeCode(code: string) {
    return this.commit({ ...this.read(), code });
  }
  save(
    draft: Draft,
    original?: Expense,
  ): { snapshot: Snapshot; expense: Expense } {
    const error = validateDraft(draft);
    if (error) throw new Error(error);
    const current = this.read();
    if (original) {
      const latest = current.expenses.find((e) => e.id === original.id);
      if (!latest || latest.version !== original.version)
        throw new ConflictError(latest);
    }
    const expense: Expense = {
      id: original?.id ?? crypto.randomUUID(),
      amount: Number(draft.amount),
      description: draft.description.trim(),
      category: draft.category,
      date: draft.date,
      version: (original?.version ?? 0) + 1,
      createdAt: original?.createdAt ?? new Date().toISOString(),
    };
    return {
      snapshot: this.commit({
        ...current,
        expenses: original
          ? current.expenses.map((e) => (e.id === original.id ? expense : e))
          : [...current.expenses, expense],
      }),
      expense,
    };
  }
  remove(original: Expense) {
    const current = this.read();
    const latest = current.expenses.find((e) => e.id === original.id);
    if (!latest || latest.version !== original.version)
      throw new ConflictError(latest);
    return this.commit({
      ...current,
      expenses: current.expenses.filter((e) => e.id !== original.id),
    });
  }
}

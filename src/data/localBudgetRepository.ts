import {
  isValidDate,
  seedSnapshot,
  validateDraft,
  type Draft,
  type Expense,
  type Snapshot,
} from "../model";
import {
  ConflictError,
  importFields,
  type ImportResult,
  type BudgetRepository,
  type SaveResult,
  type SaveOptions,
} from "../repository";
export const STORAGE_KEY = "xpns.budget.v1";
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
/** Demo adapter: localStorage when supplied, isolated memory otherwise. */
export class LocalBudgetRepository implements BudgetRepository {
  private memory: Snapshot;
  readonly persistent: boolean;
  constructor(
    private storage?: Pick<Storage, "getItem" | "setItem">,
    initial = seedSnapshot(),
    private events?: Pick<Window, "addEventListener" | "removeEventListener">,
  ) {
    this.memory = initial;
    this.persistent = !!storage;
  }
  private readCurrent(): Snapshot {
    if (!this.storage) return this.memory;
    const raw = this.storage.getItem(STORAGE_KEY);
    if (!raw) return this.memory;
    const parsed: unknown = JSON.parse(raw);
    if (!isSnapshot(parsed))
      throw new Error("Не удалось прочитать сохранённый бюджет.");
    return parsed;
  }
  async read(): Promise<Snapshot> {
    return this.readCurrent();
  }
  subscribe(onChange: () => void): () => void {
    if (!this.storage || !this.events) return () => {};
    const sync = (event: StorageEvent) => {
      if (
        event.storageArea === this.storage &&
        (event.key === STORAGE_KEY || event.key === null)
      )
        onChange();
    };
    this.events.addEventListener("storage", sync as EventListener);
    return () =>
      this.events?.removeEventListener("storage", sync as EventListener);
  }
  private commit(next: Snapshot): Snapshot {
    this.storage?.setItem(STORAGE_KEY, JSON.stringify(next));
    this.memory = next;
    return next;
  }
  async setSession(session: boolean) {
    return this.commit({ ...this.readCurrent(), session });
  }
  async changeCode(code: string) {
    return this.commit({ ...this.readCurrent(), code });
  }
  async save(draft: Draft, original?: Expense, _options?: SaveOptions): Promise<SaveResult> {
    const error = validateDraft(draft);
    if (error) throw new Error(error);
    const current = this.readCurrent();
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
  async importExpenses(drafts: Draft[], options: SaveOptions): Promise<ImportResult> {
    const fields = importFields(drafts, options);
    const current = this.readCurrent();
    const createdAt = new Date().toISOString();
    const expenses = fields.map((item) => ({
      ...item, id: crypto.randomUUID(), version: 1, createdAt,
    }));
    const snapshot = this.commit({ ...current, expenses: [...current.expenses, ...expenses] });
    return { snapshot, expenses };
  }
  async remove(original: Expense) {
    const current = this.readCurrent();
    const latest = current.expenses.find((e) => e.id === original.id);
    if (!latest || latest.version !== original.version)
      throw new ConflictError(latest);
    return this.commit({
      ...current,
      expenses: current.expenses.filter((e) => e.id !== original.id),
    });
  }
}

import { HttpClient, HttpError } from "../api/httpClient";
import { validateDraft, type Draft, type Expense, type Snapshot } from "../model";
import { ConflictError, importFields, type ImportResult, type BudgetRepository, type SaveOptions, type SaveResult } from "../repository";

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);

function expense(value: unknown): Expense {
  if (!object(value) || !identifier(value.id)
    || typeof value.amount !== "number" || typeof value.description !== "string"
    || typeof value.category !== "string" || typeof value.date !== "string"
    || !Number.isSafeInteger(value.version) || (value.version as number) < 1
    || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))
    || validateDraft({ ...value, amount: String(value.amount) } as Draft))
    throw new HttpError("invalid_response");
  return {
    id: value.id, amount: value.amount, description: value.description,
    category: value.category as Expense["category"], date: value.date,
    version: value.version as number, createdAt: value.createdAt,
  };
}

function expenseList(payload: unknown): Expense[] {
  if (!object(payload) || !Array.isArray(payload.expenses)) throw new HttpError("invalid_response");
  const expenses = payload.expenses.map(expense);
  if (new Set(expenses.map((item) => item.id)).size !== expenses.length)
    throw new HttpError("invalid_response");
  return expenses;
}

function savedExpense(payload: unknown, id?: string): Expense {
  const saved = expense(object(payload) ? payload.expense : undefined);
  if (id !== undefined && saved.id !== id) throw new HttpError("invalid_response");
  return saved;
}

/** In-memory API adapter. Request retries and refresh scheduling belong to callers. */
export class ServerBudgetRepository implements BudgetRepository {
  private memory: Snapshot;
  private readSequence = 0;
  private writeRevision = 0;

  constructor(private readonly client: HttpClient, initial: Snapshot) {
    this.memory = initial;
  }

  subscribe(_onChange: () => void): () => void {
    return () => {};
  }

  async read(): Promise<Snapshot> {
    const sequence = ++this.readSequence;
    const revision = this.writeRevision;
    const payload = await this.client.request("/api/expenses");
    const expenses = expenseList(payload);
    if (sequence === this.readSequence && revision === this.writeRevision)
      this.memory = { ...this.memory, expenses };
    return this.memory;
  }

  private async change(original: Expense, method: "PUT" | "DELETE", body: unknown): Promise<unknown> {
    if (!identifier(original.id)) throw new TypeError("Invalid expense id");
    try {
      return await this.client.request(`/api/expenses/${original.id}`, { method, body });
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status === 404) throw new ConflictError();
        if (error.status === 409 && object(error.payload) && error.payload.error === "version_conflict")
          throw new ConflictError(savedExpense(error.payload, original.id));
      }
      throw error;
    }
  }

  async save(draft: Draft, original?: Expense, options?: SaveOptions): Promise<SaveResult> {
    const error = validateDraft(draft);
    if (error) throw new Error(error);
    const fields = {
      amount: Number(draft.amount), description: draft.description.trim(),
      category: draft.category, date: draft.date,
    };
    if (original) {
      const saved = savedExpense(await this.change(original, "PUT", { ...fields, version: original.version }), original.id);
      this.writeRevision++;
      this.memory = {
        ...this.memory,
        expenses: this.memory.expenses.some((item) => item.id === saved.id)
          ? this.memory.expenses.map((item) => item.id === saved.id ? saved : item)
          : [...this.memory.expenses, saved],
      };
      return { snapshot: this.memory, expense: saved };
    }
    if (!options || typeof options.operationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(options.operationId))
      throw new TypeError("A valid operationId is required to create an expense");
    const saved = savedExpense(await this.client.request("/api/expenses", {
      method: "POST", body: { ...fields, operationId: options.operationId },
    }));
    return { expense: saved, ...await this.afterCreate() };
  }

  async importExpenses(drafts: Draft[], options: SaveOptions): Promise<ImportResult> {
    const fields = importFields(drafts, options);
    const expenses = expenseList(await this.client.request("/api/expenses/import", {
      method: "POST", body: { operationId: options.operationId, expenses: fields },
    }));
    if (expenses.length !== fields.length || expenses.some((saved, i) =>
      saved.date !== fields[i].date || saved.amount !== fields[i].amount ||
      saved.category !== fields[i].category || saved.description !== fields[i].description))
      throw new HttpError("invalid_response");
    return { expenses, ...await this.afterCreate() };
  }

  private async afterCreate() {
    this.writeRevision++;
    // A replayed POST confirms the operation, not the expense's current existence.
    try {
      return { snapshot: await this.read() };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return { snapshot: this.memory, refreshError: error };
    }
  }

  async remove(original: Expense): Promise<Snapshot> {
    const payload = await this.change(original, "DELETE", { version: original.version });
    if (!object(payload) || payload.deleted !== true) throw new HttpError("invalid_response");
    this.writeRevision++;
    this.memory = { ...this.memory, expenses: this.memory.expenses.filter((item) => item.id !== original.id) };
    return this.memory;
  }
}

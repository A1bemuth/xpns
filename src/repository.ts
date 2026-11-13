import type { HttpError } from "./api/httpClient";
import type { Draft, Expense, Snapshot } from "./model";

export class ConflictError extends Error {
  constructor(public latest?: Expense) {
    super("Запись уже изменена");
    this.name = "ConflictError";
  }
}

export type SaveOptions = { operationId: string };
export type SaveResult = {
  snapshot: Snapshot;
  /** Confirmed operation response; may no longer exist in the current history. */
  expense: Expense;
  refreshError?: HttpError;
};

/** Application boundary: views do not know where the budget is stored. */
export interface BudgetRepository {
  read(): Promise<Snapshot>;
  save(draft: Draft, original?: Expense, options?: SaveOptions): Promise<SaveResult>;
  remove(original: Expense): Promise<Snapshot>;
  /** Notify that a new read is needed; return a subscription cleanup. */
  subscribe(onChange: () => void): () => void;
}

/** Access is separate from expense persistence. Runtime capabilities describe supported actions. */
export interface GroupAccess {
  create(invitationCode: string): Promise<Snapshot>;
  enter(code?: string): Promise<Snapshot>;
  leave(): Promise<Snapshot>;
  rotateCode(): Promise<Snapshot>;
  endOtherSessions(): Promise<void>;
}

export class InvalidCodeError extends Error {
  constructor() {
    super("Этот код не подошёл. Проверьте его и попробуйте ещё раз.");
    this.name = "InvalidCodeError";
  }
}

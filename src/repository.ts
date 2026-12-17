import type { HttpError } from "./api/httpClient";
import { MAX_IMPORT_ROWS, validateDraft, type Draft, type Expense, type Snapshot } from "./model";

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

export type ImportResult = {
  snapshot: Snapshot;
  expenses: Expense[];
  refreshError?: HttpError;
};

/** Only confirmed expense fields cross the repository boundary, never OCR metadata. */
export function importFields(drafts: Draft[], { operationId }: SaveOptions) {
  if (typeof operationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(operationId))
    throw new TypeError("A valid operationId is required for import");
  if (!drafts.length || drafts.length > MAX_IMPORT_ROWS) throw new RangeError("Invalid import size");
  return drafts.map((draft) => {
    const error = validateDraft(draft);
    if (error) throw new Error(error);
    return {
      amount: Number(draft.amount), date: draft.date,
      description: draft.description.trim(), category: draft.category,
    };
  });
}

/** Application boundary: views do not know where the budget is stored. */
export interface BudgetRepository {
  read(): Promise<Snapshot>;
  save(draft: Draft, original?: Expense, options?: SaveOptions): Promise<SaveResult>;
  importExpenses(drafts: Draft[], options: SaveOptions): Promise<ImportResult>;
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

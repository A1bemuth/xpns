import { HttpError } from "../../src/api/httpClient";
/** Only loaded by Playwright's main.tsx interception, never imported by the app. */
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import type { BudgetRuntime } from "../../src/app/runtime";
import {
  seedSnapshot,
  type Draft,
  type Expense,
  type Snapshot,
} from "../../src/model";
import {
  ConflictError,
  type BudgetRepository,
  type SaveResult,
} from "../../src/repository";
import "../../src/styles.css";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let snapshot = { ...seedSnapshot(), session: true };
let bootstrap = deferred<BudgetRuntime>();
let pendingSave: ReturnType<typeof deferred<SaveResult>>;
let savedDraft: Draft;
let savedOriginal: Expense | undefined;
let pendingRead: ReturnType<typeof deferred<Snapshot>> | undefined;
let staleSnapshot: Snapshot;
const listeners = new Set<() => void>();
let saveCalls = 0;
let savedKey: string | undefined;
const calls: { draft: Draft; original?: Expense; operationId?: string }[] = [];
const operations = new Map<string, SaveResult>();
function commit(): SaveResult {
  if (savedKey && operations.has(savedKey)) return operations.get(savedKey)!;
  const expense: Expense = {
    ...savedDraft, amount: Number(savedDraft.amount),
    id: savedOriginal?.id ?? `async-expense-${operations.size}`,
    version: (savedOriginal?.version ?? 0) + 1,
    createdAt: savedOriginal?.createdAt ?? new Date().toISOString(),
  };
  snapshot = { ...snapshot, expenses: [...snapshot.expenses.filter(e => e.id !== expense.id), expense] };
  const result = { snapshot, expense };
  if (savedKey) operations.set(savedKey, result);
  return result;
}
const repository: BudgetRepository = {
  read: () => pendingRead?.promise ?? Promise.resolve(snapshot),
  save: (draft, original, options) => {
    savedKey = options?.operationId;
    calls.push({ draft: { ...draft }, original, operationId: savedKey });
    saveCalls++;
    savedDraft = { ...draft };
    savedOriginal = original;
    pendingSave = deferred<SaveResult>();
    return pendingSave.promise;
  },
  importExpenses: async () => { throw new Error("Unused in this fixture"); },
  remove: async () => {
    throw new Error("Unused in this fixture");
  },
  subscribe: (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
const runtime: BudgetRuntime = {
  mode: "demo",
  capabilities: { rotateCode: true, endOtherSessions: true },
  repository,
  snapshot,
  access: {
    create: async () => snapshot,
    enter: async () => snapshot,
    leave: async () => ({ ...snapshot, session: false }),
    rotateCode: async () => snapshot,
    endOtherSessions: async () => {},
  },
};
const controls = {
  ready: () => bootstrap.resolve(runtime),
  failLoading: () => {
    bootstrap.reject(new Error("offline"));
    bootstrap = deferred<BudgetRuntime>();
  },
  failSave: () => pendingSave.reject(new Error("offline")),
  conflict: () =>
    pendingSave.reject(
      new ConflictError({
        ...savedOriginal!,
        amount: 250000,
        version: savedOriginal!.version + 1,
      }),
    ),
  loseResponse: () => { commit(); pendingSave.reject(new HttpError("unavailable")); },
  rejectSave: (status: number) => pendingSave.reject(new HttpError(
    status === 409 ? "conflict" : "request_failed", status, { error: "operation_conflict" })),
  invalidResponse: () => pendingSave.reject(new HttpError("invalid_response", 201)),
  save: () => pendingSave.resolve(commit()),
  refreshFailure: () => {
    const result = commit();
    snapshot = { ...snapshot, expenses: snapshot.expenses.filter(e => e.id !== result.expense.id) };
    pendingSave.resolve({ ...result, snapshot, refreshError: new HttpError("unavailable") });
  },
  beginStaleRead: () => {
    staleSnapshot = snapshot;
    pendingRead = deferred<Snapshot>();
    listeners.forEach((listener) => listener());
  },
  finishStaleRead: () => {
    pendingRead!.resolve(staleSnapshot);
    pendingRead = undefined;
  },
  publish: () => {
    snapshot = {
      ...snapshot,
      expenses: snapshot.expenses.map((e, index) =>
        index === 0 ? { ...e, description: "Внешнее изменение" } : e,
      ),
    };
    listeners.forEach((listener) => listener());
  },
  stats: () => ({ saveCalls, calls, expenses: snapshot.expenses, subscribers: listeners.size }),
};
declare global {
  interface Window {
    asyncBudget: typeof controls;
  }
}
window.asyncBudget = controls;
createRoot(document.getElementById("root")!).render(
  <App createRuntime={() => bootstrap.promise} />,
);

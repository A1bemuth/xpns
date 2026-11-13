import { HttpClient, HttpError } from "../api/httpClient";
import type { BudgetRuntime, RuntimeState } from "../app/runtime";
import type { Snapshot } from "../model";
import { ServerBudgetRepository } from "./serverBudgetRepository";
import { ServerGroupAccess } from "./serverGroupAccess";

const empty = (): Snapshot => ({ schema: 1, expenses: [], code: null, session: false });
export class StaleSessionError extends Error {
  constructor() { super("Session changed"); this.name = "StaleSessionError"; }
}

/** Owns session boundaries; every adapter is permanently bound to one generation. */
export async function createServerRuntime(client = new HttpClient()): Promise<BudgetRuntime> {
  let disposed = false;
  let state: RuntimeState = { generation: 0, status: "loading", destination: null };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(listener => listener());
  const check = (generation: number) => {
    if (disposed || state.generation !== generation) throw new StaleSessionError();
  };
  const scopedClient = (generation: number) => new class extends HttpClient {
    override async request(...args: Parameters<HttpClient["request"]>) {
      check(generation);
      try {
        const result = await client.request(...args);
        check(generation);
        return result;
      } catch (error) {
        check(generation);
        if (error instanceof HttpError && error.kind === "unauthorized" && runtime.snapshot.session) {
          reset("Сессия завершилась. Войдите снова", "/login");
          throw new StaleSessionError();
        }
        throw error;
      }
    }
  }();
  let access: ServerGroupAccess;
  const bind = () => {
    const transport = scopedClient(state.generation);
    access = new ServerGroupAccess(transport);
    runtime.repository = new ServerBudgetRepository(transport, runtime.snapshot);
  };
  const reset = (message?: string, destination = "/welcome") => {
    state = { generation: state.generation + 1, status: "anonymous", message, destination };
    runtime.snapshot = empty();
    bind();
    emit();
  };
  let loading: Promise<void> | undefined;
  const load = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (loading) return loading;
    const generation = state.generation;
    state = { ...state, status: "loading" };
    emit();
    const operation = async () => {
      try {
        if (!runtime.snapshot.session) {
          const snapshot = await access.restore();
          check(generation);
          runtime.snapshot = snapshot;
          runtime.repository = new ServerBudgetRepository(scopedClient(generation), snapshot);
        }
        if (runtime.snapshot.session) {
          const snapshot = await runtime.repository.read();
          check(generation);
          runtime.snapshot = snapshot;
        }
        state = { ...state, status: runtime.snapshot.session ? "ready" : "anonymous" };
      } catch (error) {
        if (disposed || state.generation !== generation) return;
        state = { ...state, status: "error" };
      }
      emit();
    };
    const pending = operation().finally(() => { if (loading === pending) loading = undefined; });
    loading = pending;
    return pending;
  };
  const runtime: BudgetRuntime = {
    mode: "server",
    capabilities: { rotateCode: false, endOtherSessions: false },
    snapshot: empty(),
    repository: undefined!,
    access: {
      async create(invitationCode) {
        const generation = state.generation;
        const snapshot = await access.create(invitationCode);
        check(generation);
        runtime.snapshot = snapshot;
        state = { generation: generation + 1, status: "loading", destination: "/created" };
        bind();
        loading = undefined;
        void load();
        return snapshot;
      },
      async enter(code) {
        const generation = state.generation;
        const snapshot = await access.enter(code);
        check(generation);
        runtime.snapshot = snapshot;
        state = { generation: generation + 1, status: "loading", destination: code === undefined ? "/created" : "/history" };
        bind();
        loading = undefined;
        void load();
        return snapshot;
      },
      async leave() {
        const generation = state.generation;
        await access.leave();
        check(generation);
        reset();
        return runtime.snapshot;
      },
      rotateCode: () => access.rotateCode(),
      endOtherSessions: () => access.endOtherSessions(),
    },
    lifecycle: {
      getState: () => state,
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
      retry: load,
      dispose() {
        disposed = true;
        state = { ...state, generation: state.generation + 1 };
        runtime.snapshot = empty();
        bind();
        listeners.clear();
      },
    },
  };
  bind();
  await load();
  return runtime;
}

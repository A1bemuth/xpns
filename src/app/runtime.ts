import type { Snapshot } from "../model";
import type { BudgetRepository, GroupAccess } from "../repository";

export type RuntimeState = {
  generation: number;
  status: "loading" | "ready" | "anonymous" | "error";
  message?: string;
  destination: string | null;
};

/** Injected at the application root; no browser storage dependencies in screens. */
export type BudgetRuntime = {
  mode: "demo" | "server";
  capabilities: { rotateCode: boolean; endOtherSessions: boolean };
  repository: BudgetRepository;
  access: GroupAccess;
  snapshot: Snapshot;
  issue?: string;
  lifecycle?: {
    getState(): RuntimeState;
    subscribe(listener: () => void): () => void;
    retry(): Promise<void>;
    dispose(): void;
  };
};
export type RuntimeFactory = () => Promise<BudgetRuntime>;

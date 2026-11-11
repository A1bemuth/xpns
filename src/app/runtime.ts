import type { Snapshot } from "../model";
import type { BudgetRepository, GroupAccess } from "../repository";

/** Injected at the application root; no browser storage dependencies in screens. */
export type BudgetRuntime = {
  mode: "demo" | "server";
  capabilities: { rotateCode: boolean; endOtherSessions: boolean };
  repository: BudgetRepository;
  access: GroupAccess;
  snapshot: Snapshot;
  issue?: string;
};
export type RuntimeFactory = () => Promise<BudgetRuntime>;

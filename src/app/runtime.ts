import type { Snapshot } from "../model";
import type { BudgetRepository, FamilyAccess } from "../repository";

/** Injected at the application root; no browser storage dependencies in screens. */
export type BudgetRuntime = {
  mode: "demo" | "server";
  capabilities: { rotateCode: boolean; endOtherSessions: boolean };
  repository: BudgetRepository;
  access: FamilyAccess;
  snapshot: Snapshot;
  issue?: string;
};
export type RuntimeFactory = () => Promise<BudgetRuntime>;

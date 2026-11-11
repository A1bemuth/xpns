import type { BudgetRuntime } from "../app/runtime";
import { LocalBudgetRepository } from "../data/localBudgetRepository";
import { seedSnapshot } from "../model";
import { DemoFamilyAccess } from "./demoFamilyAccess";

export function memoryRuntime(snapshot = seedSnapshot()): BudgetRuntime {
  const repository = new LocalBudgetRepository(undefined, snapshot);
  return {
    mode: "demo",
    capabilities: { rotateCode: true, endOtherSessions: true },
    repository,
    access: new DemoFamilyAccess(repository),
    snapshot,
  };
}

/** Only this composition root chooses browser persistence and its fallback. */
export async function createDemoRuntime(): Promise<BudgetRuntime> {
  try {
    const repository = new LocalBudgetRepository(
      window.localStorage,
      undefined,
      window,
    );
    return {
      mode: "demo",
      capabilities: { rotateCode: true, endOtherSessions: true },
      repository,
      access: new DemoFamilyAccess(repository),
      snapshot: await repository.read(),
    };
  } catch {
    return {
      ...memoryRuntime(),
      issue:
        "Локальное хранилище недоступно или данные повреждены. Открыт временный демо-бюджет; изменения не сохранятся после закрытия. Сохранённые данные не перезаписаны.",
    };
  }
}

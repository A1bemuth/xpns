import type { Modal, SceneState } from "../app/types";
import { previewRoutes } from "../catalog";
import { saveMessage } from "../features/expenses/constants";
import { blankDraft, defaultFilters, seedSnapshot, today } from "../model";
import { ConflictError } from "../repository";
import { memoryRuntime } from "./createDemoRuntime";

/** All artificial states live here, outside the application scenarios. */
export function createPreview(preview: string) {
  const snapshot = seedSnapshot();
  snapshot.session = true;
  const original = { ...snapshot.expenses[0] };
  if (preview === "empty") snapshot.expenses = [];
  if (preview === "conflict")
    snapshot.expenses[0] = { ...original, version: 2, amount: 210000 };
  const route = previewRoutes[preview];
  const editing = route.startsWith("/edit/");
  const state: SceneState = {
    route,
    filters:
      preview === "no-results"
        ? {
            ...defaultFilters(),
            period: "custom",
            from: "2000-01-01",
            to: "2000-01-02",
          }
        : defaultFilters(),
    original: editing ? original : undefined,
    draft: editing
      ? { ...original, amount: String(original.amount) }
      : ["amount", "welcome", "history"].includes(preview)
        ? blankDraft()
        : {
            amount: "185000",
            description: "Фрукты с рынка",
            category: "groceries",
            date: today(),
          },
    conflict:
      preview === "conflict"
        ? new ConflictError(snapshot.expenses[0])
        : undefined,
    saveError: preview === "save-error" ? saveMessage : "",
    modal:
      (
        {
          "period-filter": "period",
          "category-filter": "category-filter",
          discard: "discard",
          delete: "delete",
          "change-code": "change-code",
          sessions: "sessions",
          logout: "logout",
        } as Record<string, Modal>
      )[preview] ?? null,
    loginCode: preview.startsWith("login-")
      ? preview === "login-error"
        ? "НЕВЕРНЫЙ-КОД"
        : snapshot.code ?? ""
      : "",
    loginError:
      preview === "login-error"
        ? "Этот код не подошёл. Проверьте его и попробуйте ещё раз."
        : "",
    checking: preview === "login-checking",
    loading: preview === "loading",
  };
  return { runtime: memoryRuntime(snapshot), state };
}

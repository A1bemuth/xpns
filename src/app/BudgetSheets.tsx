import { Button, CategoryGrid, DatePicker, Sheet } from "../components";
import { ChangeCodeConfirmation } from "../features/access/ChangeCodeConfirmation";
import { LogoutConfirmation } from "../features/access/LogoutConfirmation";
import { SessionsConfirmation } from "../features/access/SessionsConfirmation";
import type { useGroupAccess } from "../features/access/useGroupAccess";
import { DeleteConfirmation } from "../features/expenses/DeleteConfirmation";
import type { useDeleteExpense } from "../features/expenses/useDeleteExpense";
import type { useExpenseEditor } from "../features/expenses/useExpenseEditor";
import { CategoryFilter } from "../features/filters/CategoryFilter";
import { PeriodFilter } from "../features/filters/PeriodFilter";
import type { useBudgetFilters } from "../features/filters/useBudgetFilters";
import { isValidDate, type Expense } from "../model";
import type { BudgetRuntime } from "./runtime";
import type { Modal } from "./types";

const titles: Record<NonNullable<Modal>, string> = {
  period: "За какой период?",
  "category-filter": "Выберите категорию",
  "category-edit": "Выберите категорию",
  "date-edit": "Дата расхода",
  discard: "Оставить на потом?",
  delete: "Удалить этот расход?",
  "change-code": "Сменить код группы?",
  sessions: "Завершить другие сессии?",
  logout: "Выйти из бюджета?",
};
export function BudgetSheets({
  mode,
  capabilities,
  modal,
  close,
  filters,
  editor,
  access,
  deletion,
  selected,
  code,
}: {
  mode: BudgetRuntime["mode"];
  capabilities: BudgetRuntime["capabilities"];
  modal: Modal;
  close: () => void;
  filters: ReturnType<typeof useBudgetFilters>;
  editor: ReturnType<typeof useExpenseEditor>;
  access: ReturnType<typeof useGroupAccess>;
  deletion: ReturnType<typeof useDeleteExpense>;
  selected?: Expense;
  code: string | null;
}) {
  if (!modal || (modal === "change-code" && !capabilities.rotateCode) || (modal === "sessions" && !capabilities.endOtherSessions)) return null;
  const finish = (action: () => void) => {
    action();
    close();
  };
  return (
    <Sheet title={titles[modal]} close={close}>
      {modal === "period" && (
        <PeriodFilter
          pendingPeriod={filters.pendingPeriod}
          patchPeriod={filters.patchPeriod}
          apply={() => finish(filters.applyPeriod)}
          reset={() => finish(filters.resetPeriod)}
        />
      )}
      {modal === "category-filter" && (
        <CategoryFilter
          category={filters.filters.category}
          select={(category) => finish(() => filters.selectCategory(category))}
        />
      )}
      {modal === "category-edit" && (
        <fieldset className="control-group" disabled={editor.fieldsLocked}>
          <CategoryGrid
            value={editor.draft.category}
            onChange={(category) => finish(() => editor.patchDraft({ category }))}
          />
        </fieldset>
      )}
      {modal === "date-edit" && (
        <>
          <fieldset className="control-group" disabled={editor.fieldsLocked}>
            <DatePicker
              value={editor.draft.date}
              onChange={(date) => editor.patchDraft({ date })}
            />
          </fieldset>
          <Button disabled={!isValidDate(editor.draft.date)} onClick={close}>
            Готово
          </Button>
        </>
      )}
      {modal === "discard" && (
        <>
          <p className="sheet-description">
            {editor.awaitingRetry
              ? "Расход уже мог сохраниться. Отказ от черновика не удаляет его из бюджета."
              : "Вы уже заполнили часть полей. Если закрыть форму, эти изменения не сохранятся."}
          </p>
          <Button onClick={close}>Продолжить заполнение</Button>
          <Button subtle disabled={editor.busy} onClick={editor.discard}>
            Закрыть без сохранения
          </Button>
        </>
      )}
      {modal === "delete" && (
        <DeleteConfirmation
          selected={selected}
          remove={() => deletion.remove(selected)}
          close={close}
          busy={deletion.busy}
        />
      )}
      {modal === "change-code" && (
        <ChangeCodeConfirmation
          confirm={access.changeCode}
          close={close}
          busy={access.busy}
        />
      )}
      {modal === "sessions" && (
        <SessionsConfirmation
          confirm={access.endSessions}
          close={close}
          busy={access.busy}
        />
      )}
      {modal === "logout" && (
        <LogoutConfirmation
          mode={mode}
          error={access.error}
          code={code}
          confirm={access.logout}
          close={close}
          busy={access.busy}
        />
      )}
    </Sheet>
  );
}

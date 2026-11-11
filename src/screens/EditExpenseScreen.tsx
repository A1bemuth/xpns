import { CalendarDays, Check, ChevronRight, X } from "lucide-react";
import {
  BottomActions,
  Button,
  CategoryIcon,
  ErrorNotice,
  IconButton,
  PageHeader,
} from "../components";
import {
  categoryName,
  formatDate,
  isValidDate,
  money,
  validateDraft,
  type Draft,
} from "../model";
import type { ConflictError } from "../repository";

type Props = {
  draft: Draft;
  error: string;
  busy: boolean;
  fieldsLocked: boolean;
  awaitingRetry: boolean;
  operationConflict: boolean;
  conflict: ConflictError | null;
  closeDraft: () => void;
  patchDraft: (patch: Partial<Draft>) => void;
  openCategory: () => void;
  openDate: () => void;
  reloadConflict: () => void;
  save: (asNew?: boolean) => void;
};
export function EditExpenseScreen({
  draft,
  error,
  busy,
  fieldsLocked,
  awaitingRetry,
  operationConflict,
  conflict,
  closeDraft,
  patchDraft,
  openCategory,
  openDate,
  reloadConflict,
  save,
}: Props) {
  return (
    <div className="screen edit-screen">
      <PageHeader
        title="Редактирование"
        back={closeDraft}
        right={
          <IconButton label="Закрыть редактирование" onClick={closeDraft}>
            <X size={22} />
          </IconButton>
        }
      />
      <h1>
        Уточним детали<span className="accent-dot">.</span>
      </h1>
      <fieldset className="edit-fields control-group" disabled={fieldsLocked}>
        <label className="field-label" htmlFor="edit-amount">
          Сумма, ₫
        </label>
        <input
          className="text-input edit-amount"
          id="edit-amount"
          inputMode="numeric"
          value={draft.amount ? money(Number(draft.amount)) : ""}
          onChange={(e) => {
            const value = e.target.value.replace(/\s/g, "");
            if (/^\d{0,12}$/.test(value))
              patchDraft({ amount: value.replace(/^0+/, "") });
          }}
        />
        <label className="field-label" htmlFor="edit-description">
          Описание <span>необязательно</span>
        </label>
        <textarea
          id="edit-description"
          rows={2}
          maxLength={140}
          value={draft.description}
          placeholder="Пара слов о расходе"
          onChange={(e) => patchDraft({ description: e.target.value })}
        />
        <button className="edit-select" onClick={openCategory}>
          <CategoryIcon category={draft.category} />
          <span>
            <small>Категория</small>
            {categoryName(draft.category)}
          </span>
          <ChevronRight size={20} />
        </button>
        <button className="edit-select" onClick={openDate}>
          <CalendarDays size={24} />
          <span>
            <small>Дата</small>
            {isValidDate(draft.date)
              ? formatDate(draft.date, true)
              : "Выберите дату"}
          </span>
          <ChevronRight size={20} />
        </button>
      </fieldset>
      {conflict && (
        <div className="conflict-box" role="alert">
          <h2>Расход уже изменился</h2>
          <p>
            {conflict.latest
              ? "В другой вкладке сохранена новая версия. Ваши изменения остаются в форме."
              : "Запись удалена в другой вкладке. Ваши поля сохранены."}
          </p>
          {conflict.latest && (
            <p>
              Сейчас в бюджете:{" "}
              <strong>{money(conflict.latest.amount)} ₫</strong>
            </p>
          )}
          <Button secondary onClick={reloadConflict}>
            {conflict.latest
              ? "Загрузить актуальную версию"
              : "Вернуться в историю"}
          </Button>
          <Button subtle onClick={() => void save(true)} busy={busy}>
            Сохранить мои поля как новый расход
          </Button>
        </div>
      )}
      <BottomActions>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <Button
          disabled={operationConflict || !!conflict || !!validateDraft(draft)}
          busy={busy}
          onClick={() => void save()}
        >
          {busy ? "Сохраняем…" : awaitingRetry ? "Попробовать снова" : "Сохранить изменения"}
          {!busy && <Check size={20} />}
        </Button>
      </BottomActions>
    </div>
  );
}

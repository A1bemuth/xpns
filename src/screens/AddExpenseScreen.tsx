import { Check, Delete } from "lucide-react";
import {
  BottomActions,
  Button,
  CategoryGrid,
  CategoryIcon,
  DatePicker,
  ErrorNotice,
  NextButton,
  StepHeader,
} from "../components";
import {
  appendDigit,
  categoryName,
  isValidDate,
  money,
  type Draft,
} from "../model";

import { steps } from "../features/expenses/constants";
type Props = {
  addStep: number;
  draft: Draft;
  error: string;
  busy: boolean;
  fieldsLocked: boolean;
  awaitingRetry: boolean;
  operationConflict: boolean;
  navigate: (path: string) => void;
  closeDraft: () => void;
  patchDraft: (patch: Partial<Draft>) => void;
  save: () => void;
};
export function AddExpenseScreen({
  addStep,
  draft,
  error,
  busy,
  fieldsLocked,
  awaitingRetry,
  operationConflict,
  navigate,
  closeDraft,
  patchDraft,
  save,
}: Props) {
  return (
    <div className={`screen step-screen step-${steps[addStep]}`}>
      <StepHeader
        step={addStep + 1}
        back={() =>
          addStep === 0 ? closeDraft() : navigate(`/add/${steps[addStep - 1]}`)
        }
        close={closeDraft}
      />
      <div className="step-intro" key={addStep}>
        <p className="eyebrow">НОВЫЙ РАСХОД · {addStep + 1} ИЗ 4</p>
        <h1>
          {
            [
              "Сколько потратили?",
              "На что потратили?",
              "Куда отнесём?",
              "Когда это было?",
            ][addStep]
          }
        </h1>
        <p className="intro">
          {
            [
              "Введите сумму расхода.",
              "Добавьте описание расхода.",
              "Выберите категорию для группировки расходов.",
              "Укажите дату расхода.",
            ][addStep]
          }
        </p>
      </div>
      {awaitingRetry && addStep !== 3 && <ErrorNotice>{error}</ErrorNotice>}
      {addStep === 0 && (
        <>
          <div className="amount-display">
            <output
              className={
                draft.amount.length > 9
                  ? "small"
                  : draft.amount.length > 7
                    ? "medium"
                    : ""
              }
              aria-label="Сумма расхода"
            >
              {money(Number(draft.amount))}
            </output>
            <span>₫</span>
            <p className="caption">Вьетнамские донги · без копеек</p>
          </div>
          <div className="number-pad" aria-label="Цифровая клавиатура">
            {[
              "1",
              "2",
              "3",
              "4",
              "5",
              "6",
              "7",
              "8",
              "9",
              "000",
              "0",
              "backspace",
            ].map((key) => (
              <button
                key={key}
                disabled={fieldsLocked}
                aria-label={
                  key === "backspace" ? "Удалить последнюю цифру" : key
                }
                onClick={() =>
                  patchDraft({ amount: appendDigit(draft.amount, key) })
                }
              >
                {key === "backspace" ? (
                  <Delete size={26} strokeWidth={1.5} />
                ) : (
                  key
                )}
              </button>
            ))}
          </div>
          <BottomActions>
            <NextButton
              onClick={() => navigate("/add/description")}
              disabled={!Number(draft.amount)}
            />
          </BottomActions>
        </>
      )}
      {addStep === 1 && (
        <>
          <form
            className="description-field"
            onSubmit={(event) => {
              event.preventDefault();
              if (!fieldsLocked) navigate("/add/category");
            }}
          >
            <label className="field-label" htmlFor="description">
              Описание <span>необязательно</span>
            </label>
            <input
              className="text-input"
              type="text"
              enterKeyHint="next"
              disabled={fieldsLocked}
              id="description"
              placeholder="Например, кофе"
              maxLength={140}
              value={draft.description}
              onChange={(e) => patchDraft({ description: e.target.value })}
            />
            <span className="character-count">
              {draft.description.length} / 140
            </span>
          </form>
          <div className="small-recap">
            <span>Вы потратили</span>
            <strong>{money(Number(draft.amount))} ₫</strong>
          </div>
          <BottomActions>
            <NextButton onClick={() => navigate("/add/category")} />
            <Button
              subtle
              disabled={fieldsLocked}
              onClick={() => {
                patchDraft({ description: "" });
                navigate("/add/category");
              }}
            >
              Пропустить
            </Button>
          </BottomActions>
        </>
      )}
      {addStep === 2 && (
        <>
          <fieldset className="control-group" disabled={fieldsLocked}>
            <CategoryGrid
              value={draft.category}
              onChange={(category) => {
                patchDraft({ category });
                navigate("/add/date");
              }}
            />
          </fieldset>
          <BottomActions>
            {fieldsLocked && <NextButton onClick={() => navigate("/add/date")} />}
            <Button
              subtle
              disabled={fieldsLocked}
              onClick={() => {
                patchDraft({ category: "other" });
                navigate("/add/date");
              }}
            >
              Пропустить — выбрать «Прочее»
            </Button>
          </BottomActions>
        </>
      )}
      {addStep === 3 && (
        <>
          <fieldset className="control-group" disabled={fieldsLocked}>
            <DatePicker
              value={draft.date}
              onChange={(date) => patchDraft({ date })}
            />
          </fieldset>
          <div className="expense-preview">
            <span className="category-badge">
              <CategoryIcon category={draft.category} size={28} />
            </span>
            <span>
              <strong>
                {draft.description || categoryName(draft.category)}
              </strong>
              <small>{categoryName(draft.category)}</small>
            </span>
            <strong>{money(Number(draft.amount))} ₫</strong>
          </div>
          <BottomActions>
            {error && <ErrorNotice>{error}</ErrorNotice>}
            <Button
              onClick={() => void save()}
              busy={busy}
              disabled={operationConflict || !isValidDate(draft.date) || !Number(draft.amount)}
            >
              {busy
                ? "Сохраняем…"
                : error
                  ? "Попробовать снова"
                  : "Сохранить расход"}
              {!busy && <Check size={20} />}
            </Button>
            <p className="demo-note">Сохранится в вашем групповом бюджете</p>
          </BottomActions>
        </>
      )}
    </div>
  );
}

import { Check, ChevronDown, Link2, Pencil, Trash2, Unlink } from "lucide-react";
import { useState } from "react";
import {
  BottomActions, Button, CategoryIcon, ErrorNotice, IconButton, PageHeader, Sheet,
} from "../components";
import { unlink, type ImportRow, type Labels } from "../features/expenses/importRows";
import { ScreenshotPicker } from "../features/expenses/ScreenshotPicker";
import { useExpenseImport } from "../features/expenses/useExpenseImport";
import { categories, categoryName, formatDate, money, type CategoryId } from "../model";
import type { BudgetRepository, ImportResult } from "../repository";

type Props = {
  initialFile?: File;
  repository: BudgetRepository;
  back: () => void;
  onSaved: (result: ImportResult) => void;
};

export function ImportExpensesScreen({ initialFile, repository, back, onSaved }: Props) {
  const review = useExpenseImport(initialFile, repository, onSaved);
  const { rows, update, locked, error, reading } = review;
  const [editing, setEditing] = useState<ImportRow>();
  const [discard, setDiscard] = useState(false);
  const included = rows.filter((row) => !row.match);
  const count = included.length;
  const amount = included.reduce((sum, row) => sum + row.amount, 0);
  return (
    <div className="screen import-screen">
      <fieldset className="control-group" disabled={review.busy}>
        <PageHeader title="Импорт из Bybit" back={() => count ? setDiscard(true) : back()} />
      </fieldset>
      {reading ? (
        <div className="empty-state" role="status">
          <h1>{review.progress < 1 ? "Читаем скриншот" : "Сверяем с бюджетом"}</h1>
          <progress aria-label="Распознавание" value={review.progress} max={1} />
          <p>Скриншот обрабатывается на устройстве. В бюджет попадут только подтверждённые расходы.</p>
          <Button secondary onClick={back}>Отменить</Button>
        </div>
      ) : !rows.length ? (
        <div className="empty-state">
          <h1>Расходы со скриншота</h1>
          {error ? <ErrorNotice>{error}</ErrorNotice> : <p>Нет расходов для сохранения. Выберите скриншот истории платежей Bybit.</p>}
          <ScreenshotPicker pick={review.setFile} />
          <Button subtle onClick={back}>Вернуться в историю</Button>
        </div>
      ) : (
        <>
          <h1>Проверьте расходы<span className="accent-dot">.</span></h1>
          <p className="caption import-hint">
            Только успешные платежи. Названия из Bybit даны для справки и не сохранятся.
          </p>
          {review.skipped > 0 && (
            <p className="import-warning">Не удалось прочитать строк: {review.skipped}. Сверьте список со скриншотом.</p>
          )}
          <fieldset className="control-group" disabled={locked}>
            <ol className="import-list" aria-label="Распознанные расходы">
              {rows.map((row) => (
                <li className={row.match ? "import-card matched" : "import-card"} key={row.key}>
                  <div className="import-head">
                    <PaymentSummary row={row} />
                    {!row.match && (
                      <div className="import-tools">
                        <IconButton label="Редактировать" onClick={() => setEditing(row)}>
                          <Pencil size={19} />
                        </IconButton>
                        <IconButton label="Удалить из списка" onClick={() => update(row.key, () => null)}>
                          <Trash2 size={19} />
                        </IconButton>
                      </div>
                    )}
                  </div>
                  <p className="import-merchant">Bybit: {row.merchant || "название не распознано"}</p>
                  {row.match ? (
                    <div className="import-match">
                      <p><Link2 size={18} aria-hidden="true" /> Возможно, уже в бюджете</p>
                      <strong>{row.match.description || categoryName(row.match.category)}</strong>
                      <span>Не добавим повторно.</span>
                      <Button secondary onClick={() => update(row.key, unlink)}>
                        <Unlink size={17} aria-hidden="true" /> Убрать связь
                      </Button>
                    </div>
                  ) : (
                    <RowFields value={row} change={(fields) =>
                      update(row.key, (item) => ({ ...item, ...fields }))} />
                  )}
                </li>
              ))}
            </ol>
          </fieldset>
          <BottomActions>
            {error && <ErrorNotice>{error}</ErrorNotice>}
            <div className="import-total" role="status">
              <span>К добавлению: {count} из {rows.length}</span>
              <strong>{money(amount)} ₫</strong>
            </div>
            <Button onClick={review.save} busy={review.busy} disabled={!count || review.conflict}>
              {review.busy ? "Сохраняем…" : review.awaitingRetry ? "Повторить отправку" : "Сохранить весь список"}
              {!review.busy && <Check size={20} aria-hidden="true" />}
            </Button>
            {!count && <Button subtle onClick={back}>Вернуться в историю</Button>}
          </BottomActions>
        </>
      )}
      {editing && (
        <Sheet title="Редактирование" close={() => setEditing(undefined)}>
          <PaymentSummary row={editing} />
          <p className="import-merchant">Bybit: {editing.merchant || "название не распознано"}</p>
          <RowFields value={editing} change={(fields) => setEditing({ ...editing, ...fields })} />
          <Button onClick={() => {
            update(editing.key, (row) => ({ ...row, description: editing.description, category: editing.category }));
            setEditing(undefined);
          }}>Сохранить изменения</Button>
        </Sheet>
      )}
      {discard && (
        <Sheet title="Закрыть список?" close={() => setDiscard(false)}>
          <p className="sheet-description">{review.awaitingRetry
            ? "Расходы уже могли сохраниться. Перед следующим импортом проверьте историю."
            : "Если выйти, изменения в списке не сохранятся."}</p>
          <Button onClick={() => setDiscard(false)}>Продолжить проверку</Button>
          <Button subtle onClick={back}>Закрыть без сохранения</Button>
        </Sheet>
      )}
    </div>
  );
}

function PaymentSummary({ row }: { row: ImportRow }) {
  return (
    <div className="import-payment">
      <h2>{money(row.amount)} ₫</h2>
      <time dateTime={row.date + "T" + row.time}>
        {formatDate(row.date, true)} · {row.time}
      </time>
    </div>
  );
}

function RowFields({ value, change }: { value: Labels; change: (labels: Labels) => void }) {
  return (
    <div className="import-fields">
      <label>
        Название
        <input
          type="text" maxLength={140} placeholder="Например, обед" value={value.description}
          onChange={(event) => change({ description: event.target.value, category: value.category })}
        />
      </label>
      <label>
        Категория
        <span className="import-category">
          <CategoryIcon category={value.category} size={18} />
          <select value={value.category} onChange={(event) =>
            change({ description: value.description, category: event.target.value as CategoryId })}>
            {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <ChevronDown size={18} aria-hidden="true" />
        </span>
      </label>
    </div>
  );
}

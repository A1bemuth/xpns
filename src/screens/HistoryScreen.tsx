import { ChevronDown, Plus, RefreshCw, SlidersHorizontal, Wallet } from "lucide-react";
import { Button, ExpenseRow, IconButton } from "../components";
import { ScreenshotPicker } from "../features/expenses/ScreenshotPicker";
import {
  categoryName,
  dayLabel,
  type Expense,
  type Filters,
  money,
  periodLabel,
  total,
} from "../model";
import { BudgetHeader } from "./BudgetHeader";
export function HistoryScreen({
  mode,
  expenses,
  allEmpty,
  filters,
  highlighted,
  loading,
  refresh,
  refreshing,
  navigate,
  openPeriod,
  openCategory,
  reset,
  add,
  pickScreenshot,
}: {
  mode: "demo" | "server";
  expenses: Expense[];
  allEmpty: boolean;
  filters: Filters;
  highlighted: string;
  loading: boolean;
  refresh: () => Promise<void>;
  refreshing: boolean;
  navigate: (path: string) => void;
  openPeriod: () => void;
  openCategory: () => void;
  reset: () => void;
  add: () => void;
  pickScreenshot: (file: File | null) => void;
}) {
  const groups = [...new Set(expenses.map((e) => e.date))];
  return (
    <div className="screen history-screen">
      <BudgetHeader navigate={navigate} active="history" />
      <section className="balance">
        <p className="eyebrow">РАСХОДЫ ЗА ПЕРИОД</p>
        <div
          className={`balance-amount ${String(total(expenses)).length > 9 ? "smaller" : ""}`}
        >
          {money(total(expenses))}
          <span>₫</span>
        </div>
        <button className="period-button" onClick={openPeriod}>
          {periodLabel(filters)}
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      </section>
      <div className="history-toolbar">
        <h1>
          Расходы <span>{expenses.length}</span>
        </h1>
        <div className="history-toolbar-actions">
          <button
            className={`chip filter-chip ${filters.category !== "all" ? "active" : ""}`}
            onClick={openCategory}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            <span className="filter-chip-label">
              {filters.category === "all" ? "Все категории" : categoryName(filters.category)}
            </span>
          </button>
          {mode === "server" && (
            <IconButton label={refreshing ? "Обновляем…" : "Обновить"} disabled={refreshing}
              title="Обновить" onClick={() => void refresh()}>
              <RefreshCw size={19} className={refreshing ? "spin" : ""} />
            </IconButton>
          )}
        </div>
      </div>
      {loading ? (
        <div
          className="loading-list"
          role="status"
          aria-label="Загрузка расходов"
        >
          <span className="caption">Загружаем расходы…</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton" />
          ))}
        </div>
      ) : expenses.length ? (
        <div className="expense-groups">
          {groups.map((date) => (
            <section className="day-group" key={date}>
              <div className="day-heading">
                <h2>{dayLabel(date)}</h2>
                <span>
                  {money(total(expenses.filter((e) => e.date === date)))} ₫
                </span>
              </div>
              <div className="expense-list">
                {expenses
                  .filter((e) => e.date === date)
                  .map((e) => (
                    <ExpenseRow
                      key={e.id}
                      expense={e}
                      highlighted={e.id === highlighted}
                      onClick={() => navigate(`/expense/${e.id}`)}
                    />
                  ))}
              </div>
            </section>
          ))}
          <p className="history-footnote">История расходов за выбранный период.</p>
        </div>
      ) : (
        <div className="empty-state">
          {allEmpty ? (
            <Wallet size={44} strokeWidth={1.3} />
          ) : (
            <SlidersHorizontal size={40} strokeWidth={1.3} />
          )}
          <h2>{allEmpty ? "Расходов пока нет" : "Расходы не найдены"}</h2>
          <p>
            {allEmpty
              ? mode === "server" ? "В группе пока нет расходов. Добавьте первый общий расход." : "Кофе, продукты или поездка домой — добавьте свой первый расход."
              : "За этот период нет расходов с выбранными условиями."}
          </p>
          <Button secondary onClick={allEmpty ? add : reset}>
            {allEmpty ? "Добавить первый расход" : "Сбросить фильтры"}
          </Button>
        </div>
      )}
      <div className="fab-stack">
        <ScreenshotPicker pick={pickScreenshot} floating />
        <button className="fab" type="button" onClick={add} aria-label="Добавить расход">
          <Plus size={29} strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

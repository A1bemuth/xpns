import { ChevronDown } from "lucide-react";
import { CategoryIcon } from "../components";
import {
  categoryTotals,
  type Expense,
  type Filters,
  money,
  periodLabel,
  total,
} from "../model";
import { BudgetHeader } from "./BudgetHeader";
export function SummaryScreen({
  expenses,
  filters,
  navigate,
  openPeriod,
  selectCategory,
}: {
  expenses: Expense[];
  filters: Filters;
  navigate: (path: string) => void;
  openPeriod: () => void;
  selectCategory: (id: Filters["category"]) => void;
}) {
  return (
    <div className="screen summary-screen">
      <BudgetHeader navigate={navigate} active="summary" />
      <section className="balance">
        <p className="eyebrow">ОБЩАЯ КАРТИНА</p>
        <h1 className="summary-title">
          На что ушли
          <br />
          ваши деньги<span>.</span>
        </h1>
        <button className="period-button" onClick={openPeriod}>
          {periodLabel(filters)}
          <ChevronDown size={17} />
        </button>
      </section>
      <div className="summary-total">
        <span>Всего потрачено</span>
        <strong>
          {money(total(expenses))} <span className="currency">₫</span>
        </strong>
      </div>
      <div className="summary-list">
        {categoryTotals(expenses).map((c) => (
          <button
            className="summary-row"
            key={c.id}
            onClick={() => selectCategory(c.id)}
          >
            <span className="category-badge">
              <CategoryIcon category={c.id} />
            </span>
            <span className="summary-category">
              <span className="summary-label">
                <span>{c.name}</span>
                <strong>{money(c.amount)} ₫</strong>
              </span>
              <span className="bar-track">
                <span style={{ width: `${c.percent}%` }} />
              </span>
              <span className="summary-percent">
                {new Intl.NumberFormat("ru-RU", {
                  maximumFractionDigits: 1,
                }).format(c.percent)}{" "}
                %
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="summary-note">
        Нажмите на категорию,
        <br />
        чтобы посмотреть её расходы.
      </p>
    </div>
  );
}

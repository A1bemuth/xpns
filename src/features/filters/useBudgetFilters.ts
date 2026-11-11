import { useState } from "react";
import {
  defaultFilters,
  filterExpenses,
  type Expense,
  type Filters,
} from "../../model";

export function useBudgetFilters(
  expenses: Expense[],
  initial = defaultFilters(),
) {
  const [filters, setFilters] = useState(initial);
  const [pendingPeriod, setPendingPeriod] = useState(filters);
  const selectCategory = (category: Filters["category"]) =>
    setFilters((f) => ({ ...f, category }));
  const revealExpense = (expense: Expense) => {
    setFilters((current) => {
      const next = { ...current, category: "all" as const };
      if (!filterExpenses([expense], next).length) {
        next.period = "custom";
        next.from = next.to = expense.date;
      }
      return next;
    });
  };
  return {
    filters,
    pendingPeriod,
    expenses: filterExpenses(expenses, filters),
    summaryExpenses: filterExpenses(expenses, { ...filters, category: "all" }),
    selectCategory,
    revealExpense,
    reset: () => setFilters(defaultFilters()),
    beginPeriod: () => setPendingPeriod(filters),
    patchPeriod: (patch: Partial<Filters>) =>
      setPendingPeriod((f) => ({ ...f, ...patch })),
    applyPeriod: () => setFilters(pendingPeriod),
    resetPeriod: () =>
      setFilters((f) => ({ ...defaultFilters(), category: f.category })),
  };
}

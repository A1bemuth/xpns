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
  const revealExpenses = (items: Expense[]) => {
    setFilters((current) => {
      const next = { ...current, category: "all" as const };
      if (filterExpenses(items, next).length !== items.length) {
        const dates = items.map((item) => item.date).sort();
        next.period = "custom";
        next.from = dates[0];
        next.to = dates[dates.length - 1];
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
    revealExpenses,
    revealExpense: (expense: Expense) => revealExpenses([expense]),
    reset: () => setFilters(defaultFilters()),
    beginPeriod: () => setPendingPeriod(filters),
    patchPeriod: (patch: Partial<Filters>) =>
      setPendingPeriod((f) => ({ ...f, ...patch })),
    applyPeriod: () => setFilters(pendingPeriod),
    resetPeriod: () =>
      setFilters((f) => ({ ...defaultFilters(), category: f.category })),
  };
}

import { type CategoryId, type Draft, type Expense } from "../../model";
import type { Payment } from "./ocr";

export type Labels = { description: string; category: CategoryId };
export type ImportRow = Payment & Labels & {
  key: number;
  match?: Expense;
  unlinkedFrom?: string;
};

export function reviewRows(payments: Payment[], expenses: Expense[]): ImportRow[] {
  return matchRows(payments.map((payment, key) => ({
    ...payment, key, description: "", category: "other",
  })), expenses);
}

// Payments of the same amount on the same day can be real, separate purchases.
// Pair one-to-one, using all group expenses, not just the current history filter.
export function matchRows(rows: ImportRow[], expenses: Expense[]): ImportRow[] {
  const ignored = new Set(rows.map((row) => row.unlinkedFrom));
  const available = new Map<string, Expense[]>();
  const key = (item: Pick<Expense, "date" | "amount">) => item.date + ":" + item.amount;
  for (const expense of expenses) {
    if (ignored.has(expense.id)) continue;
    const group = key(expense);
    const candidates = available.get(group) ?? [];
    candidates.push(expense);
    available.set(group, candidates);
  }
  return rows.map((row) => ({
    ...row,
    match: row.unlinkedFrom ? undefined : available.get(key(row))?.shift(),
  }));
}

export function unlink(row: ImportRow): ImportRow {
  return row.match ? { ...row, unlinkedFrom: row.match.id, match: undefined } : row;
}

export function importDrafts(rows: ImportRow[]): Draft[] {
  return rows.filter((row) => !row.match).map(({ date, amount, description, category }) => ({
    date, amount: String(amount), description, category,
  }));
}

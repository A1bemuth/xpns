export const TIME_ZONE = "Asia/Ho_Chi_Minh";
export const DEFAULT_CODE = "XPNS-2026";
export const MAX_AMOUNT = 999_999_999_999;
export const MAX_IMPORT_ROWS = 50;
export const categories = [
  { id: "groceries", name: "Продукты" },
  { id: "cafe", name: "Кафе" },
  { id: "transport", name: "Транспорт" },
  { id: "rent", name: "Аренда" },
  { id: "fun", name: "Развлечения" },
  { id: "other", name: "Прочее" },
] as const;
export type CategoryId = (typeof categories)[number]["id"];
export type Expense = {
  id: string;
  amount: number;
  description: string;
  category: CategoryId;
  date: string;
  version: number;
  createdAt: string;
};
export type Draft = Pick<Expense, "description" | "category" | "date"> & {
  amount: string;
};
export type Period = "month" | "today" | "week" | "previous" | "custom";
export type Filters = {
  period: Period;
  category: CategoryId | "all";
  from: string;
  to: string;
};
export type Snapshot = {
  schema: 1;
  expenses: Expense[];
  /** null when the server cannot reveal the code; never persist server credentials. */
  code: string | null;
  session: boolean;
};
export const categoryName = (id: CategoryId) =>
  categories.find((c) => c.id === id)!.name;
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 })
    .format(value)
    .replace(/\u00a0/g, " ");
export function today(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((type) => parts.find((p) => p.type === type)!.value)
    .join("-");
}
export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function previousThursday(date = today()): string {
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDate(date, -weekday - 4);
}
export const blankDraft = (): Draft => ({
  amount: "",
  description: "",
  category: "other",
  date: today(),
});
export const defaultFilters = (): Filters => ({
  period: "month",
  category: "all",
  from: today().slice(0, 7) + "-01",
  to: today(),
});
export function monthBounds(date: string, offset = 0): [string, string] {
  const d = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + offset);
  const from = d.toISOString().slice(0, 10);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return [from, d.toISOString().slice(0, 10)];
}
export function periodBounds(
  filters: Filters,
  date = today(),
): [string, string] {
  if (filters.period === "today") return [date, date];
  if (filters.period === "week") {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    return [shiftDate(date, -weekday), shiftDate(date, 6 - weekday)];
  }
  if (filters.period === "custom") return [filters.from, filters.to];
  return monthBounds(date, filters.period === "previous" ? -1 : 0);
}
export function filterExpenses(
  expenses: Expense[],
  filters: Filters,
  date = today(),
): Expense[] {
  const [from, to] = periodBounds(filters, date);
  return expenses
    .filter(
      (e) =>
        e.date >= from &&
        e.date <= to &&
        (filters.category === "all" || e.category === filters.category),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
}
export const total = (expenses: Expense[]) =>
  expenses.reduce((sum, e) => sum + e.amount, 0);
export function categoryTotals(expenses: Expense[]) {
  const sum = total(expenses);
  return categories
    .map((c) => {
      const amount = total(expenses.filter((e) => e.category === c.id));
      return { ...c, amount, percent: sum ? (amount / sum) * 100 : 0 };
    })
    .sort((a, b) => b.amount - a.amount);
}
export function formatDate(date: string, long = false): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: long ? "long" : "short",
    ...(long ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
export function dayLabel(date: string): string {
  return `${date === today() ? "Сегодня · " : date === shiftDate(today(), -1) ? "Вчера · " : ""}${formatDate(date)}`;
}
export function periodLabel(filters: Filters): string {
  if (filters.period === "today") return "Сегодня";
  if (filters.period === "week") return "Эта неделя";
  if (filters.period === "custom")
    return `${formatDate(filters.from)} — ${formatDate(filters.to)}`;
  const [from] = periodBounds(filters);
  const label = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${from}T12:00:00Z`));
  return label.replace(" г.", "").replace(/^./, (c) => c.toUpperCase());
}
export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value >= "1900-01-01" &&
    value <= "2100-12-31"
  );
}
export function validateDraft(draft: Draft): string | null {
  const amount = Number(draft.amount);
  if (
    !/^\d+$/.test(draft.amount) ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount > MAX_AMOUNT
  )
    return "Введите сумму от 1 до 999 999 999 999 ₫.";
  if (!isValidDate(draft.date)) return "Выберите корректную дату.";
  if (!categories.some((c) => c.id === draft.category))
    return "Выберите категорию.";
  if (draft.description.length > 140)
    return "Описание должно быть не длиннее 140 символов.";
  return null;
}
export function appendDigit(current: string, key: string): string {
  if (key === "backspace") return current.slice(0, -1);
  const next = (current + key).replace(/^0+/, "");
  return next.length <= 12 ? next : current;
}
export function seedSnapshot(date = today()): Snapshot {
  const [start] = monthBounds(date);
  const [previous] = monthBounds(date, -1);
  const currentDay = Number(date.slice(-2));
  const thisDay = (day: number) =>
    `${start.slice(0, 8)}${String(Math.min(day, currentDay)).padStart(2, "0")}`;
  const records: [number, string, CategoryId, string][] = [
    [185000, "Фрукты с рынка", "groceries", date],
    [95000, "Кофе вдвоём", "cafe", date],
    [42000, "Поездка на Grab", "transport", date],
    [320000, "Покупки в WinMart", "groceries", shiftDate(date, -1)],
    [180000, "Ужин в любимом кафе", "cafe", shiftDate(date, -1)],
    [250000, "Вечер в кино", "fun", thisDay(6)],
    [8500000, "Аренда квартиры", "rent", thisDay(1)],
    [450000, "Всё для дома", "other", thisDay(3)],
    [275000, "Продукты на неделю", "groceries", thisDay(4)],
    [65000, "Поездка к морю", "transport", thisDay(5)],
    [8500000, "Аренда квартиры", "rent", `${previous.slice(0, 8)}01`],
    [1250000, "Продукты на неделю", "groceries", `${previous.slice(0, 8)}08`],
    [480000, "Субботний завтрак", "cafe", `${previous.slice(0, 8)}12`],
    [320000, "Поездки по городу", "transport", `${previous.slice(0, 8)}15`],
    [680000, "Поездка в горы", "fun", `${previous.slice(0, 8)}20`],
    [210000, "Мелочи для дома", "other", `${previous.slice(0, 8)}25`],
  ];
  return {
    schema: 1,
    code: DEFAULT_CODE,
    session: false,
    expenses: records.map(
      ([amount, description, category, expenseDate], i) => ({
        id: `demo-${i + 1}`,
        amount,
        description,
        category,
        date: expenseDate,
        version: 1,
        createdAt: `${expenseDate}T${String(18 - i).padStart(2, "0")}:00:00Z`,
      }),
    ),
  };
}

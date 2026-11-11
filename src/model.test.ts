import { describe, expect, it } from "vitest";
import {
  appendDigit,
  blankDraft,
  categoryTotals,
  defaultFilters,
  filterExpenses,
  isValidDate,
  money,
  periodBounds,
  previousThursday,
  seedSnapshot,
  today,
  total,
  validateDraft,
} from "./model";
import { BudgetRepository, ConflictError, STORAGE_KEY } from "./repository";

describe("money and input", () => {
  it("formats whole dong and millions without rounding", () => {
    expect(money(1_234_567)).toBe("1 234 567");
    expect(money(999_999_999_999)).toBe("999 999 999 999");
  });
  it("handles 000, leading zeros, delete and the upper bound", () => {
    expect(appendDigit("", "000")).toBe("");
    expect(appendDigit("1", "000")).toBe("1000");
    expect(appendDigit("1000", "000")).toBe("1000000");
    expect(appendDigit("1000000", "backspace")).toBe("100000");
    expect(appendDigit("999999999999", "0")).toBe("999999999999");
  });
  it("accepts optional descriptions and rejects invalid amounts or dates", () => {
    const draft = { ...blankDraft(), amount: "1000000" };
    expect(validateDraft(draft)).toBeNull();
    for (const amount of ["0", "-1", "1.5", "1e6", "1000000000000"])
      expect(validateDraft({ ...draft, amount })).toBeTruthy();
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2028-02-29")).toBe(true);
  });
});
describe("family dates and periods", () => {
  it("uses Ho Chi Minh calendar dates near UTC midnight", () => {
    expect(today(new Date("2026-11-11T17:00:00Z"))).toBe("2026-11-12");
    expect(today(new Date("2026-11-11T16:59:59Z"))).toBe("2026-11-11");
  });
  it.each(["2026-11-09", "2026-11-11", "2026-11-12", "2026-11-15"])(
    "previous week means Thursday for %s",
    (date) => {
      expect(previousThursday(date)).toBe("2026-11-05");
    },
  );
  it("handles week, month and year boundaries", () => {
    expect(previousThursday("2026-01-01")).toBe("2025-12-25");
    expect(
      periodBounds({ ...defaultFilters(), period: "previous" }, "2026-01-10"),
    ).toEqual(["2025-12-01", "2025-12-31"]);
    expect(
      periodBounds({ ...defaultFilters(), period: "week" }, "2026-11-11"),
    ).toEqual(["2026-11-09", "2026-11-15"]);
  });
  it("keeps history and category totals consistent with filters", () => {
    const all = seedSnapshot("2026-11-11").expenses;
    const month = filterExpenses(all, defaultFilters(), "2026-11-11");
    expect(total(month)).toBe(10362000);
    expect(categoryTotals(month).reduce((sum, c) => sum + c.amount, 0)).toBe(
      total(month),
    );
    expect(
      categoryTotals(month).reduce((sum, c) => sum + c.percent, 0),
    ).toBeCloseTo(100);
    expect(
      filterExpenses(
        all,
        { ...defaultFilters(), category: "rent" },
        "2026-11-11",
      ),
    ).toHaveLength(1);
    expect(
      filterExpenses(
        all,
        {
          ...defaultFilters(),
          period: "custom",
          from: "2026-11-11",
          to: "2026-11-11",
        },
        "2026-11-11",
      ),
    ).toHaveLength(3);
    expect(
      categoryTotals([]).every((c) => c.amount === 0 && c.percent === 0),
    ).toBe(true);
  });
});
describe("local repository", () => {
  const draft = {
    ...blankDraft(),
    amount: "1000000",
    description: "Тестовый расход",
  };
  it("persists login, code and CRUD across adapter instances", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    const repo = new BudgetRepository(storage);
    const before = total(repo.read().expenses);
    repo.setSession(true);
    repo.changeCode("VMESTE-1234");
    const saved = repo.save(draft);
    expect(total(saved.snapshot.expenses)).toBe(before + 1000000);
    const other = new BudgetRepository(storage);
    expect(other.read().session).toBe(true);
    expect(other.read().code).toBe("VMESTE-1234");
    const edited = other.save({ ...draft, amount: "2000000" }, saved.expense);
    expect(edited.expense.version).toBe(2);
    expect(total(repo.read().expenses)).toBe(before + 2000000);
    expect(total(repo.remove(edited.expense).expenses)).toBe(before);
    repo.setSession(false);
    expect(other.read().session).toBe(false);
    expect(data.has(STORAGE_KEY)).toBe(true);
  });
  it("rejects stale edits and deletions without overwriting", () => {
    const repo = new BudgetRepository();
    const first = repo.save(draft).expense;
    const second = repo.save({ ...draft, amount: "2000000" }, first).expense;
    expect(() => repo.save(draft, first)).toThrow(ConflictError);
    expect(() => repo.remove(first)).toThrow(ConflictError);
    expect(repo.read().expenses.find((e) => e.id === first.id)?.amount).toBe(
      2000000,
    );
    repo.remove(second);
    expect(() => repo.save(draft, second)).toThrow(ConflictError);
  });
  it("does not mutate the model on a failed storage write", () => {
    const repo = new BudgetRepository({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    const before = repo.read();
    expect(() => repo.save(draft)).toThrow("quota");
    expect(repo.read()).toEqual(before);
    expect(draft.amount).toBe("1000000");
  });
  it("does not replace corrupt data", () => {
    const repo = new BudgetRepository({
      getItem: () => '{"schema":7}',
      setItem: () => {
        throw new Error("must not write");
      },
    });
    expect(() => repo.read()).toThrow("Не удалось прочитать");
  });
});

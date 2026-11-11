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

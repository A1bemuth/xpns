import { describe, expect, it } from "vitest";
import { type Expense } from "../../model";
import { importDrafts, matchRows, reviewRows, unlink } from "./importRows";

const sample = { date: "2026-03-05", amount: 12345, time: "09:00:00", merchant: "TEST STORE" };
const previous: Expense = {
  id: "existing", amount: sample.amount, date: sample.date, description: "Уже внесён",
  category: "cafe", version: 1, createdAt: "2026-03-05T08:00:00Z",
};

describe("screenshot review", () => {
  it("matches only on calendar date and amount, never copies the reference into a draft", () => {
    const rows = reviewRows([sample, { ...sample, date: "2026-03-04" }, { ...sample, amount: 12346 }], [previous]);
    expect(rows.map((r) => r.match?.id)).toEqual(["existing", undefined, undefined]);
    expect(importDrafts(rows)).toEqual([
      { description: "", amount: "12345", date: "2026-03-04", category: "other" },
      { description: "", amount: "12346", date: "2026-03-05", category: "other" },
    ]);
  });

  it("preserves repeated real purchases and consumes each budget item at most once", () => {
    const payments = Array.from({ length: 8 }, (_, i) => ({ ...sample, time: "10:00:0" + i }));
    const history = [previous, { ...previous, id: "second" }];
    const rows = reviewRows(payments, history);
    expect(rows[0].match).toBe(previous);
    expect(rows[1].match?.id).toBe("second");
    expect(importDrafts(rows)).toHaveLength(6);
    rows[0] = { ...unlink(rows[0]), description: "Другой платёж" };
    const checked = matchRows(rows, history);
    expect(importDrafts(checked)).toHaveLength(7);
    expect(importDrafts(checked)[0].description).toBe("Другой платёж");
    expect(checked[1].match?.id).toBe("second");
  });

  it("keeps draft labels across changes from another participant", () => {
    const [row] = reviewRows([sample], []);
    row.description = "Пирожок";
    const linked = matchRows([row], [previous]);
    expect(importDrafts(linked)).toHaveLength(0);
    expect(importDrafts(matchRows(linked, []))[0].description).toBe("Пирожок");
    expect(importDrafts(linked.map(unlink))[0].description).toBe("Пирожок");
  });
});

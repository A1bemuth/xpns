import { describe, expect, it } from "vitest";
import { parsePayment } from "./parse";

describe("Bybit payment parsing", () => {
  const timestamp = "2024-02-29 23:59:59";
  const value = "12,345,678.00 VND";

  it("keeps the calendar day, full time, integer VND and reference label", () => {
    expect(parsePayment(value, timestamp, "  EXAMPLE  STORE ")).toEqual({
      amount: 12345678, date: "2024-02-29", time: "23:59:59", merchant: "EXAMPLE STORE",
    });
  });

  it("allows OCR to omit spaces between date/time and before the currency", () => {
    expect(parsePayment("990.00VND", "2024-02-2901:02:03", "TEST")).toMatchObject({
      amount: 990, date: "2024-02-29", time: "01:02:03",
    });
  });

  it.each([
    "12,345.00 USD", "12,345 VND", "12,345.12 VND", "12,34.00 VND",
    "1,2O0.00 VND", "0.00 VND", "-123.00 VND", "1,000,000,000,000.00 VND",
  ])("rejects uncertain, partial or invalid amounts: %s", (text) => {
    expect(parsePayment(text, timestamp, "SHOP")).toBeNull();
  });

  it.each(["2023-02-29 12:11:00", "2025-12-23", "2025-01-02 24:01:01", "2025-01-02 19:61:09", ""])(
    "never guesses dates or times: %s", (text) => {
      expect(parsePayment(value, text, "SHOP")).toBeNull();
    },
  );
});

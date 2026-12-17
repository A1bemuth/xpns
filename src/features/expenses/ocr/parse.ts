import { isValidDate, MAX_AMOUNT } from "../../../model";

export type Payment = {
  date: string;
  amount: number;
  merchant: string;
  time: string;
};

// Reject missing digits, malformed groups, fractions and other currencies.
// Don't "correct" ambiguous digits: the amount and date aren't editable.
export function parsePayment(value: string, timestamp: string, name: string): Payment | null {
  const match = /^([1-9]\d{0,2}(?:,\d{3})*)\.00\s*VND$/.exec(value.trim());
  const when = /^(\d{4}-\d{2}-\d{2})\s*([01]\d:[0-5]\d:[0-5]\d|2[0-3]:[0-5]\d:[0-5]\d)$/.exec(timestamp.trim());
  const merchant = name.trim().replace(/\s+/g, " ");
  if (!match || !when || !isValidDate(when[1]) || !merchant) return null;
  const amount = Number(match[1].replaceAll(",", ""));
  if (amount > MAX_AMOUNT) return null;
  return { amount, date: when[1], time: when[2], merchant };
}

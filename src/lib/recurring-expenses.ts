export const RECURRENCE_PERIODS = ["daily", "weekly", "monthly"] as const;
export type RecurrencePeriod = (typeof RECURRENCE_PERIODS)[number];

/** Real number of days in the month a given day belongs to. */
export function daysInMonth(day: Date = new Date()): number {
  return new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
}

/**
 * Spread a recurring cost over a single day so daily profit reflects rent, salaries, etc.
 * Monthly costs use the actual length of that month (28/29/30/31), never a flat 30.
 */
export function dailyShare(amount: number, period: RecurrencePeriod, day: Date = new Date()): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (period === "daily") return amount;
  if (period === "weekly") return amount / 7;
  return amount / daysInMonth(day);
}

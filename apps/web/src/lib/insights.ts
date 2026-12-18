import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@billsplit/contracts";

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  groceries: "Groceries",
  rent: "Rent",
  utilities: "Utilities",
  dining: "Dining out",
  transport: "Transport",
  other: "Other",
};

/** Select options in a stable order, "Other" last. */
export const CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((value) => ({
  value,
  label: CATEGORY_LABELS[value],
}));

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-11" -> "Nov 2026" (UTC, so the label never shifts by a day). */
export function monthLabel(month: string): string {
  if (!MONTH_RE.test(month)) return month;
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Months between two YYYY-MM values, both included (0 when either is malformed). */
export function monthSpan(from: string, to: string): number {
  if (!MONTH_RE.test(from) || !MONTH_RE.test(to)) return 0;
  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  return index(to) - index(from) + 1;
}

/**
 * The month range to request, from untrusted URL params: malformed values are dropped, a
 * reversed range is swapped, and a range longer than `max` keeps its last `max` months.
 */
export function insightRange(
  from: string | undefined,
  to: string | undefined,
  thisMonth: string,
  max: number,
): { from: string; to: string } {
  const f = from && MONTH_RE.test(from) ? from : undefined;
  const t = to && MONTH_RE.test(to) ? to : undefined;
  let end = t ?? f ?? thisMonth;
  let start = f ?? end;
  if (start > end) [start, end] = [end, start];
  if (monthSpan(start, end) > max) {
    const index = Number(end.slice(0, 4)) * 12 + Number(end.slice(5, 7)) - 1 - (max - 1);
    start = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  }
  return { from: start, to: end };
}

/** A real calendar date as YYYY-MM-DD ("2026-02-30" is not). */
export function isIsoDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The month `n` months before a YYYY-MM month ("2026-02", 3 -> "2025-11"). */
export function monthsBack(month: string, n: number): string {
  if (!MONTH_RE.test(month)) return month;
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 - n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

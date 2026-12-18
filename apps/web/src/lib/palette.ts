import type { ExpenseCategory } from "@billsplit/contracts";

/** Background classes for series (people, categories). Written out so Tailwind sees them. */
export const SERIES_BG = [
  "bg-s1",
  "bg-s2",
  "bg-s3",
  "bg-s4",
  "bg-s5",
  "bg-s7",
  "bg-s8",
  "bg-s6",
] as const;

/** A stable colour for the i-th person or thing in a list; wraps after eight. */
export function seriesBg(i: number): string {
  return SERIES_BG[((i % SERIES_BG.length) + SERIES_BG.length) % SERIES_BG.length]!;
}

export const CATEGORY_BG: Record<ExpenseCategory, string> = {
  groceries: "bg-s1",
  rent: "bg-s4",
  utilities: "bg-s3",
  dining: "bg-s2",
  transport: "bg-s5",
  other: "bg-s6",
};

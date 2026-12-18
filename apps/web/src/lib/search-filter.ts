import type { ExpenseCategory } from "@billsplit/contracts";
import { EXPENSE_CATEGORIES } from "@billsplit/contracts";
import { iconFor } from "./expense-icon";

export interface Chip<T extends string> {
  value: T;
  count: number;
}

interface Hit {
  description: string;
  category: ExpenseCategory;
}

/** Only values the page can offer; anything else in the URL is ignored. */
export function parseCategory(raw: unknown): ExpenseCategory | null {
  return typeof raw === "string" && (EXPENSE_CATEGORIES as readonly string[]).includes(raw)
    ? (raw as ExpenseCategory)
    : null;
}

/**
 * Chips for the kinds and categories present in a result set, busiest first, and the hits that
 * pass the chosen filters. Counts on each row of chips respect the other row's choice, so the
 * numbers always add up to what clicking would show. A kind that isn't in the results is dropped.
 */
export function filterHits<H extends Hit>(
  hits: readonly H[],
  chosen: { kind?: string | null; category?: ExpenseCategory | null },
): {
  kinds: Chip<string>[];
  categories: Chip<ExpenseCategory>[];
  visible: H[];
  kind: string | null;
} {
  const withKind = hits.map((h) => ({ hit: h, kind: iconFor(h.description, h.category).key }));
  const category = chosen.category ?? null;
  const inCategory = withKind.filter((h) => !category || h.hit.category === category);
  const kind = chosen.kind && inCategory.some((h) => h.kind === chosen.kind) ? chosen.kind : null;
  const ofKind = withKind.filter((h) => !kind || h.kind === kind);

  return {
    kinds: tally(inCategory.map((h) => h.kind)),
    categories: tally(ofKind.map((h) => h.hit.category)),
    visible: inCategory.filter((h) => !kind || h.kind === kind).map((h) => h.hit),
    kind,
  };
}

function tally<T extends string>(values: T[]): Chip<T>[] {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

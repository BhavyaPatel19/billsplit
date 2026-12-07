import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { schema, type Db } from "@billsplit/db";
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type Insights,
  type InsightsCategory,
  type InsightsPerson,
} from "@billsplit/contracts";

/** Per month, category and person: their share and what they paid. */
export interface ShareRow {
  month: string;
  category: ExpenseCategory;
  participantId: string;
  shareCents: number;
  paidCents: number;
}

/** Per month and category: how many bills and their total. */
export interface BillRow {
  month: string;
  category: ExpenseCategory;
  count: number;
  totalCents: number;
}

/** "2026-11" -> "2026-12". */
export function nextMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Every month from `from` to `to`, both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = nextMonth(m)) out.push(m);
  return out;
}

/**
 * Monthly totals per person (their share) and per category. Share rows are already resolved
 * to current identities or are resolved by `resolve`; people with nothing still appear, so the
 * table always lists the whole group.
 */
export function buildInsights(args: {
  currency: string;
  from: string;
  to: string;
  people: readonly { id: string; name: string }[];
  shares: readonly ShareRow[];
  bills: readonly BillRow[];
  resolve?: (participantId: string) => string;
}): Insights {
  const resolve = args.resolve ?? ((id: string) => id);
  const nameOf = new Map(args.people.map((p) => [p.id, p.name]));

  const peopleOf = (rows: readonly ShareRow[]): InsightsPerson[] => {
    const tally = new Map(args.people.map((p) => [p.id, { share: 0, paid: 0 }]));
    for (const r of rows) {
      const id = resolve(r.participantId);
      const t = tally.get(id) ?? { share: 0, paid: 0 };
      t.share += r.shareCents;
      t.paid += r.paidCents;
      tally.set(id, t);
    }
    return [...tally]
      .map(([participantId, t]) => ({
        participantId,
        name: nameOf.get(participantId) ?? "Former member",
        shareCents: t.share,
        paidCents: t.paid,
      }))
      .sort((a, b) => b.shareCents - a.shareCents || a.name.localeCompare(b.name));
  };

  const categoriesOf = (rows: readonly BillRow[]): InsightsCategory[] => {
    const tally = new Map<ExpenseCategory, { total: number; count: number }>();
    for (const r of rows) {
      const t = tally.get(r.category) ?? { total: 0, count: 0 };
      t.total += r.totalCents;
      t.count += r.count;
      tally.set(r.category, t);
    }
    return [...tally]
      .map(([category, t]) => ({ category, totalCents: t.total, count: t.count }))
      .sort(
        (a, b) =>
          b.totalCents - a.totalCents ||
          EXPENSE_CATEGORIES.indexOf(a.category) - EXPENSE_CATEGORIES.indexOf(b.category),
      );
  };

  const sum = (rows: readonly BillRow[]) => ({
    totalCents: rows.reduce((n, r) => n + r.totalCents, 0),
    count: rows.reduce((n, r) => n + r.count, 0),
  });

  return {
    currency: args.currency,
    from: args.from,
    to: args.to,
    ...sum(args.bills),
    people: peopleOf(args.shares),
    categories: categoriesOf(args.bills),
    months: monthsBetween(args.from, args.to).map((month) => {
      const bills = args.bills.filter((b) => b.month === month);
      return {
        month,
        ...sum(bills),
        people: peopleOf(args.shares.filter((s) => s.month === month)),
        categories: categoriesOf(bills),
      };
    }),
  };
}

/** The share and bill rows for live expenses of one group dated within the months. */
export async function loadInsightRows(
  db: Db,
  groupId: string,
  from: string,
  to: string,
): Promise<{ shares: ShareRow[]; bills: BillRow[] }> {
  const e = schema.expenses;
  const v = schema.expenseVersions;
  const s = schema.expenseShares;
  const month = sql<string>`to_char(${v.spentOn}, 'YYYY-MM')`;
  const where = and(
    eq(e.groupId, groupId),
    isNull(e.deletedAt),
    gte(v.spentOn, `${from}-01`),
    lt(v.spentOn, `${nextMonth(to)}-01`),
  );

  const [shares, bills] = await Promise.all([
    db
      .select({
        month,
        category: v.category,
        participantId: s.participantId,
        shareCents: sql<string>`sum(${s.owedCents})`,
        paidCents: sql<string>`sum(${s.paidCents})`,
      })
      .from(e)
      .innerJoin(v, eq(v.id, e.currentVersionId))
      .innerJoin(s, eq(s.versionId, v.id))
      .where(where)
      .groupBy(month, v.category, s.participantId),
    db
      .select({
        month,
        category: v.category,
        count: sql<string>`count(*)`,
        totalCents: sql<string>`sum(${v.totalCents})`,
      })
      .from(e)
      .innerJoin(v, eq(v.id, e.currentVersionId))
      .where(where)
      .groupBy(month, v.category),
  ]);

  return {
    shares: shares.map((r) => ({
      month: r.month,
      category: r.category,
      participantId: r.participantId,
      shareCents: Number(r.shareCents),
      paidCents: Number(r.paidCents),
    })),
    bills: bills.map((r) => ({
      month: r.month,
      category: r.category,
      count: Number(r.count),
      totalCents: Number(r.totalCents),
    })),
  };
}

import { and, desc, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { schema, type Db } from "@billsplit/db";
import type { SearchQuery, SearchResponse } from "@billsplit/contracts";

/** Most hits of each kind in one response. */
export const SEARCH_LIMIT = 50;
/** Words beyond this are ignored, so a pasted paragraph cannot build a huge query. */
const MAX_TERMS = 8;

/**
 * The searchable words of a query: lowercased runs of letters and digits, deduplicated. Only
 * these characters reach `to_tsquery`, so its operators (`&`, `|`, `!`, `:`) can never be
 * injected, and the query is still passed as a bound parameter.
 */
export function searchTerms(q: string | undefined): string[] {
  const words = (q ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/** Every word must appear, each as a prefix: "trad jo" finds "Trader Joe's". */
export function toPrefixTsquery(terms: readonly string[]): string {
  return terms.map((t) => `${t}:*`).join(" & ");
}

/** The names that contain a word starting with one of the terms, for showing why a bill matched. */
export function matchingNames(names: readonly unknown[], terms: readonly string[]): string[] {
  if (terms.length === 0) return [];
  return names
    .filter((n): n is string => typeof n === "string")
    .filter((n) => searchTerms(n).some((w) => terms.some((t) => w.startsWith(t))));
}

/** YYYY-MM-DD that is also a real calendar shape; anything else falls back to the upload day. */
const PRINTED_DATE = String.raw`^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$`;

/**
 * Search one group's live expenses (current versions) and scanned receipts. The group id comes
 * from {@link requireMembership}; every query is filtered by it, so other groups never leak in.
 */
export async function searchGroup(
  db: Db,
  groupId: string,
  q: SearchQuery,
  /** Maps a merged placeholder to the person it became. */
  resolve: (participantId: string) => string = (id) => id,
): Promise<SearchResponse> {
  const terms = searchTerms(q.q);
  const tsquery = terms.length
    ? sql`to_tsquery('simple'::regconfig, ${toPrefixTsquery(terms)})`
    : null;
  const v = schema.expenseVersions;
  const r = schema.receipts;

  const receiptDate = sql<string>`coalesce(
    case when ${r.ocr}->>'date' ~ ${PRINTED_DATE} then ${r.ocr}->>'date' end,
    to_char(${r.createdAt} at time zone 'UTC', 'YYYY-MM-DD'))`;

  const [expenseRows, receiptRows] = await Promise.all([
    db
      .select({
        id: schema.expenses.id,
        description: v.description,
        category: v.category,
        spentOn: v.spentOn,
        payerId: v.payerId,
        totalCents: v.totalCents,
        currency: v.currency,
        itemNames: sql<unknown>`jsonb_path_query_array(${v.input}, '$.items[*].name')`,
      })
      .from(schema.expenses)
      .innerJoin(v, eq(v.id, schema.expenses.currentVersionId))
      .where(
        and(
          eq(schema.expenses.groupId, groupId),
          isNull(schema.expenses.deletedAt),
          tsquery ? sql`${v.search} @@ ${tsquery}` : undefined,
          q.from ? gte(v.spentOn, q.from) : undefined,
          q.to ? lte(v.spentOn, q.to) : undefined,
        ),
      )
      .orderBy(desc(v.spentOn), desc(schema.expenses.createdAt))
      .limit(SEARCH_LIMIT + 1),
    db
      .select({
        id: r.id,
        status: r.status,
        merchant: sql<string | null>`${r.ocr}->>'merchant'`,
        totalCents: sql<string | null>`${r.ocr}->>'totalCents'`,
        currency: sql<string | null>`${r.ocr}->>'currency'`,
        itemNames: sql<unknown>`jsonb_path_query_array(${r.ocr}, '$.items[*].description')`,
        date: receiptDate,
      })
      .from(r)
      .where(
        and(
          eq(r.groupId, groupId),
          // Only receipts that were read; an upload in flight has nothing to search.
          isNotNull(r.ocr),
          tsquery ? sql`${r.search} @@ ${tsquery}` : undefined,
          q.from ? sql`${receiptDate} >= ${q.from}` : undefined,
          q.to ? sql`${receiptDate} <= ${q.to}` : undefined,
        ),
      )
      .orderBy(desc(receiptDate), desc(r.createdAt))
      .limit(SEARCH_LIMIT + 1),
  ]);

  const names = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const toCents = (value: string | null) => {
    const n = value === null ? NaN : Number(value);
    return Number.isSafeInteger(n) ? n : null;
  };

  return {
    expenses: expenseRows.slice(0, SEARCH_LIMIT).map((e) => ({
      kind: "expense" as const,
      id: e.id,
      description: e.description,
      category: e.category,
      spentOn: e.spentOn,
      payerId: resolve(e.payerId),
      totalCents: e.totalCents,
      currency: e.currency,
      matchedItems: matchingNames(names(e.itemNames), terms),
    })),
    receipts: receiptRows.slice(0, SEARCH_LIMIT).map((row) => ({
      kind: "receipt" as const,
      id: row.id,
      merchant: row.merchant,
      date: row.date,
      status: row.status,
      totalCents: toCents(row.totalCents),
      currency: row.currency,
      matchedItems: matchingNames(names(row.itemNames), terms),
    })),
    truncated: expenseRows.length > SEARCH_LIMIT || receiptRows.length > SEARCH_LIMIT,
  };
}

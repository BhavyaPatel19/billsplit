import { sql } from "drizzle-orm";
import {
  bigint,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { groups, participants } from "./groups.js";
import { recurringExpenses } from "./recurring.js";
import { tsvector } from "./types.js";

const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();
/** Money in minor units. JS numbers are exact up to 2^53, far above any bill. */
const cents = () => bigint({ mode: "number" });

/** A small fixed set for monthly insights; bills default to "other". */
export const expenseCategory = pgEnum("expense_category", [
  "groceries",
  "rent",
  "utilities",
  "dining",
  "transport",
  "other",
]);

/**
 * The FX snapshot of an amount entered in another currency than the group's. All null when it
 * was entered in the group's currency. The rate is an exact decimal string (group-currency units
 * per original unit), frozen when saved, so balances never move when market rates do.
 */
const fxColumns = () => ({
  /** ISO 4217 code the amount was entered in. */
  originalCurrency: char({ length: 3 }),
  fxRate: numeric({ precision: 24, scale: 12 }),
  /** "ecb" (reference rate) or "manual" (typed in). */
  fxSource: text(),
  /** The day the rate is for. */
  fxAsOf: date({ mode: "string" }),
});

const fxChecks = (name: string, t: { fxRate: AnyPgColumn; originalCurrency: AnyPgColumn }) => [
  check(`${name}_fx_rate_positive`, sql`${t.fxRate} is null or ${t.fxRate} > 0`),
  check(`${name}_fx_complete`, sql`(${t.originalCurrency} is null) = (${t.fxRate} is null)`),
];

/**
 * An expense is a stable identity; its content lives in immutable versions. Editing creates a
 * new version and moves `currentVersionId`, so history and "who changed what" are never lost.
 */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    currentVersionId: uuid().references((): AnyPgColumn => expenseVersions.id, {
      onDelete: "set null",
    }),
    createdBy: uuid().references(() => participants.id, { onDelete: "set null" }),
    /** Client-supplied Idempotency-Key, so a retried POST never creates a duplicate. */
    idempotencyKey: text(),
    /** Set when a recurring schedule posted it; with the occurrence number, unique. */
    recurringExpenseId: uuid().references(() => recurringExpenses.id, { onDelete: "set null" }),
    recurringOccurrence: integer(),
    createdAt,
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("expenses_group_id_idx").on(t.groupId),
    uniqueIndex("expenses_recurring_occurrence_uidx")
      .on(t.recurringExpenseId, t.recurringOccurrence)
      .where(sql`${t.recurringExpenseId} is not null`),
    uniqueIndex("expenses_group_idempotency_uidx")
      .on(t.groupId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
  ],
);

export const expenseVersions = pgTable(
  "expense_versions",
  {
    id: uuid().primaryKey().defaultRandom(),
    expenseId: uuid()
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    version: integer().notNull(),
    description: text().notNull(),
    /** The group's currency: `totalCents` and the shares are in it, and balances add them up. */
    currency: char({ length: 3 }).notNull(),
    spentOn: date({ mode: "string" }).notNull(),
    payerId: uuid()
      .notNull()
      .references(() => participants.id),
    totalCents: cents().notNull(),
    category: expenseCategory().notNull().default("other"),
    /**
     * The validated request (items, splits, adjustments) in the original currency; the split
     * engine recomputes the per-item breakdown from it.
     */
    input: jsonb().notNull(),
    /** Total in `originalCurrency` minor units, when the bill was in another currency. */
    originalTotalCents: cents(),
    ...fxColumns(),
    /**
     * Description plus item names, for archive search. 'simple' config: no stemming or stop
     * words, so merchant names and non-English items match as typed.
     */
    search: tsvector()
      .notNull()
      .generatedAlwaysAs(
        sql`to_tsvector('simple'::regconfig, description || ' ' || coalesce(jsonb_path_query_array(input, '$.items[*].name')::text, ''))`,
      ),
    createdBy: uuid().references(() => participants.id, { onDelete: "set null" }),
    createdAt,
  },
  (t) => [
    unique("expense_versions_expense_version_uq").on(t.expenseId, t.version),
    ...fxChecks("expense_versions", t),
    index("expense_versions_search_idx").using("gin", t.search),
  ],
);

/** Per-person result of a version: what they paid and what their share is. Drives balances. */
export const expenseShares = pgTable(
  "expense_shares",
  {
    versionId: uuid()
      .notNull()
      .references(() => expenseVersions.id, { onDelete: "cascade" }),
    participantId: uuid()
      .notNull()
      .references(() => participants.id),
    paidCents: cents().notNull(),
    owedCents: cents().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.participantId] }),
    index("expense_shares_participant_idx").on(t.participantId),
  ],
);

/** A recorded payment between two people in a group ("Bo paid Ana $5.14"). */
export const settlements = pgTable(
  "settlements",
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    fromId: uuid()
      .notNull()
      .references(() => participants.id),
    toId: uuid()
      .notNull()
      .references(() => participants.id),
    /** In the group's currency (converted with the snapshot below when paid in another one). */
    amountCents: cents().notNull(),
    currency: char({ length: 3 }).notNull(),
    /** Amount in `originalCurrency` minor units, when paid in another currency. */
    originalAmountCents: cents(),
    ...fxColumns(),
    note: text(),
    createdBy: uuid().references(() => participants.id, { onDelete: "set null" }),
    idempotencyKey: text(),
    createdAt,
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("settlements_group_id_idx").on(t.groupId),
    uniqueIndex("settlements_group_idempotency_uidx")
      .on(t.groupId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check("settlements_amount_positive", sql`${t.amountCents} > 0`),
    check("settlements_distinct_parties", sql`${t.fromId} <> ${t.toId}`),
    ...fxChecks("settlements", t),
  ],
);

/**
 * Reference rates already fetched, one per currency pair and requested day, so the FX source is
 * asked at most once a day per pair and a quote shown in the form matches the one saved.
 */
export const fxRates = pgTable(
  "fx_rates",
  {
    base: char({ length: 3 }).notNull(),
    quote: char({ length: 3 }).notNull(),
    /** The day that was asked for. */
    day: date({ mode: "string" }).notNull(),
    rate: numeric({ precision: 24, scale: 12 }).notNull(),
    /** The publication day of the rate (the last business day on or before `day`). */
    asOf: date({ mode: "string" }).notNull(),
    source: text().notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.base, t.quote, t.day] }),
    check("fx_rates_rate_positive", sql`${t.rate} > 0`),
  ],
);

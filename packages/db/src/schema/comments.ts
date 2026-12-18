import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { expenses, settlements } from "./expenses.js";
import { groups, participants } from "./groups.js";

export const commentKind = pgEnum("comment_kind", ["comment", "exclusion_request"]);
export const exclusionStatus = pgEnum("exclusion_status", ["open", "approved", "declined"]);

/**
 * The conversation under one expense or payment. Most entries are plain comments. An
 * `exclusion_request` is someone asking to be taken off an expense's split ("I didn't use the
 * olive oil"); it carries a status, and approving it writes a new expense version without them.
 * A person has at most one open request per expense.
 */
export const expenseComments = pgTable(
  "expense_comments",
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    expenseId: uuid().references(() => expenses.id, { onDelete: "cascade" }),
    settlementId: uuid().references(() => settlements.id, { onDelete: "cascade" }),
    /** Null once the author is removed from the group; the comment stays. */
    authorParticipantId: uuid().references(() => participants.id, { onDelete: "set null" }),
    body: text().notNull(),
    kind: commentKind().notNull().default("comment"),
    /** Only for exclusion requests. */
    status: exclusionStatus(),
    resolvedByParticipantId: uuid().references(() => participants.id, { onDelete: "set null" }),
    resolvedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expense_comments_expense_idx").on(t.expenseId, t.createdAt),
    index("expense_comments_settlement_idx").on(t.settlementId, t.createdAt),
    uniqueIndex("expense_comments_one_open_request_uidx")
      .on(t.expenseId, t.authorParticipantId)
      .where(sql`${t.kind} = 'exclusion_request' and ${t.status} = 'open'`),
    check(
      "expense_comments_one_subject",
      sql`(${t.expenseId} is null) <> (${t.settlementId} is null)`,
    ),
    check(
      "expense_comments_request_on_expense",
      sql`${t.kind} = 'comment' or (${t.expenseId} is not null and ${t.status} is not null)`,
    ),
    check(
      "expense_comments_status_only_on_requests",
      sql`${t.kind} = 'exclusion_request' or ${t.status} is null`,
    ),
    check("expense_comments_body_length", sql`char_length(${t.body}) <= 1000`),
  ],
);

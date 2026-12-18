import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth.js";
import { groups } from "./groups.js";

/**
 * Questions asked of the group assistant, and its answers. Each row counts towards the asker's
 * daily limit and records what the answer cost. A row with no answer yet is a question in flight;
 * it is deleted if the model fails, so a failure does not use up the limit.
 */
export const assistantQuestions = pgTable(
  "assistant_questions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    question: text().notNull(),
    answer: text(),
    model: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    costMicroUsd: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("assistant_questions_user_created_idx").on(t.userId, t.createdAt),
    index("assistant_questions_group_user_created_idx").on(t.groupId, t.userId, t.createdAt),
  ],
);

import { z } from "zod";
import { CentsSchema, ExpenseCategorySchema } from "./expenses.js";

export const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

/** At most this many months in one request. */
export const INSIGHTS_MAX_MONTHS = 36;

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

export const InsightsQuerySchema = z
  .object({
    /** First and last month to include; both default to the current month (UTC). */
    from: MonthSchema.optional(),
    to: MonthSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ["to"],
    message: "The period ends before it starts",
  })
  .refine((q) => !q.from || !q.to || monthIndex(q.to) - monthIndex(q.from) < INSIGHTS_MAX_MONTHS, {
    path: ["to"],
    message: `Pick at most ${INSIGHTS_MAX_MONTHS} months`,
  });
export type InsightsQuery = z.infer<typeof InsightsQuerySchema>;

export const InsightsPersonSchema = z.object({
  participantId: z.uuid(),
  name: z.string(),
  /** Their share of the bills. */
  shareCents: CentsSchema,
  /** What they paid up front. */
  paidCents: CentsSchema,
});
export type InsightsPerson = z.infer<typeof InsightsPersonSchema>;

export const InsightsCategorySchema = z.object({
  category: ExpenseCategorySchema,
  totalCents: CentsSchema,
  count: z.int().min(0),
});
export type InsightsCategory = z.infer<typeof InsightsCategorySchema>;

export const InsightsMonthSchema = z.object({
  month: MonthSchema,
  totalCents: CentsSchema,
  count: z.int().min(0),
  people: z.array(InsightsPersonSchema),
  categories: z.array(InsightsCategorySchema),
});
export type InsightsMonth = z.infer<typeof InsightsMonthSchema>;

export const InsightsSchema = z.object({
  currency: z.string(),
  from: MonthSchema,
  to: MonthSchema,
  totalCents: CentsSchema,
  count: z.int().min(0),
  /** Totals for the whole range, largest share first. */
  people: z.array(InsightsPersonSchema),
  /** Largest first; categories with no bills are left out. */
  categories: z.array(InsightsCategorySchema),
  /** One entry per month in the range, oldest first, empty months included. */
  months: z.array(InsightsMonthSchema),
});
export type Insights = z.infer<typeof InsightsSchema>;

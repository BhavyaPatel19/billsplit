import { z } from "zod";
import { CentsSchema, ExpenseCategorySchema } from "./expenses.js";
import { ReceiptStatusSchema } from "./receipts.js";

export const SearchQuerySchema = z
  .object({
    /** Words to find in descriptions, merchants and item names; each matches as a word prefix. */
    q: z.string().trim().max(200).optional(),
    /** First and last day to include (both optional). */
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ["to"],
    message: "The period ends before it starts",
  });
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchExpenseHitSchema = z.object({
  kind: z.literal("expense"),
  id: z.uuid(),
  description: z.string(),
  category: ExpenseCategorySchema,
  spentOn: z.iso.date(),
  payerId: z.uuid(),
  totalCents: CentsSchema,
  currency: z.string(),
  /** Item names that contain a searched word (empty when only the description matched). */
  matchedItems: z.array(z.string()),
});
export type SearchExpenseHit = z.infer<typeof SearchExpenseHitSchema>;

export const SearchReceiptHitSchema = z.object({
  kind: z.literal("receipt"),
  id: z.uuid(),
  merchant: z.string().nullable(),
  /** The date printed on the receipt, or the upload day (UTC) when it has none. */
  date: z.iso.date(),
  status: ReceiptStatusSchema,
  totalCents: CentsSchema.nullable(),
  currency: z.string().nullable(),
  matchedItems: z.array(z.string()),
});
export type SearchReceiptHit = z.infer<typeof SearchReceiptHitSchema>;

export const SearchResponseSchema = z.object({
  expenses: z.array(SearchExpenseHitSchema),
  receipts: z.array(SearchReceiptHitSchema),
  /** True when more matched than were returned; narrow the words or the dates. */
  truncated: z.boolean(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

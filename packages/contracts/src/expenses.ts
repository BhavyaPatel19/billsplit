import { z } from "zod";
import {
  CurrencySchema,
  FxRateSchema,
  FxSnapshotSchema,
  OriginalAmountSchema,
} from "./currency.js";

/** Amount in minor units (cents). Always an integer. */
export const CentsSchema = z.int().describe("Amount in minor units (cents)");

const ParticipantId = z.uuid();

export const DateRangeSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((r) => r.from <= r.to, { message: "The range ends before it starts" });

/** One person in a household split: their room weight, move dates and days away. */
export const ResidentSchema = z.object({
  participantId: ParticipantId,
  /** Room weight for rent (square feet, or relative such as 1.2). Defaults to 1. */
  weight: z.number().min(0).max(1_000_000).optional(),
  movedInOn: z.iso.date().optional(),
  movedOutOn: z.iso.date().optional(),
  /** Days away; only reduce `usage` bills. */
  away: z.array(DateRangeSchema).max(50).optional(),
});
export type ResidentInput = z.infer<typeof ResidentSchema>;

export const ProrationBasisSchema = z.enum(["rent", "usage"]);
export type ProrationBasis = z.infer<typeof ProrationBasisSchema>;

export const HouseholdSplitSchema = z.object({
  kind: z.literal("household"),
  /** rent: room weight × days living there. usage: days present (trips come off). */
  basis: ProrationBasisSchema,
  /** The days the bill covers, both ends included. */
  period: DateRangeSchema,
  residents: z.array(ResidentSchema).min(1).max(100),
});
export type HouseholdSplitInput = z.infer<typeof HouseholdSplitSchema>;

export const SplitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("equal"), participantIds: z.array(ParticipantId).min(1).max(100) }),
  z.object({
    kind: z.literal("exact"),
    amounts: z
      .array(z.object({ participantId: ParticipantId, amount: CentsSchema.min(0) }))
      .min(1)
      .max(100),
  }),
  z.object({
    kind: z.literal("percent"),
    percents: z
      .array(z.object({ participantId: ParticipantId, percent: z.number().min(0).max(100) }))
      .min(1)
      .max(100),
  }),
  z.object({
    kind: z.literal("shares"),
    shares: z
      .array(z.object({ participantId: ParticipantId, shares: z.int().min(0).max(1000) }))
      .min(1)
      .max(100),
  }),
  HouseholdSplitSchema,
]);
export type SplitInput = z.infer<typeof SplitSchema>;

export const ExpenseItemInputSchema = z.object({
  name: z.string().trim().min(1, "Name the item").max(120),
  /** Unit price. */
  amountCents: CentsSchema.min(0),
  quantity: z.int().min(1).max(999).default(1),
  split: SplitSchema,
});
export type ExpenseItemInput = z.infer<typeof ExpenseItemInputSchema>;

export const AdjustmentKindSchema = z.enum(["tax", "tip", "discount", "fee"]);
export const AdjustmentAllocationSchema = z.enum(["proportional", "equal", "payer"]);

export const AdjustmentInputSchema = z.object({
  kind: AdjustmentKindSchema,
  /** Positive magnitude; a discount reduces the bill. */
  amountCents: CentsSchema.min(0),
  allocation: AdjustmentAllocationSchema.default("proportional"),
});
export type AdjustmentInput = z.infer<typeof AdjustmentInputSchema>;

/** Fixed categories for monthly insights. Mirrors the `expense_category` enum in the database. */
export const EXPENSE_CATEGORIES = [
  "groceries",
  "rent",
  "utilities",
  "dining",
  "transport",
  "other",
] as const;
export const ExpenseCategorySchema = z.enum(EXPENSE_CATEGORIES);
export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

export const ExpenseInputSchema = z.object({
  description: z.string().trim().min(1, "Describe the expense").max(120),
  /** Defaults to "other". */
  category: ExpenseCategorySchema.optional(),
  /** ISO date; defaults to today. */
  spentOn: z.iso.date().optional(),
  payerId: ParticipantId,
  items: z.array(ExpenseItemInputSchema).min(1, "Add at least one item").max(200),
  adjustments: z.array(AdjustmentInputSchema).max(20).default([]),
});
export type ExpenseInput = z.infer<typeof ExpenseInputSchema>;

/**
 * Currency fields of a request that may be in another currency than the group's. With neither,
 * the amounts are in the group's currency (or, on an edit, the expense's current currency).
 */
const ForeignCurrencyFields = {
  /** ISO 4217 code the amounts are in; defaults to the group's currency. */
  currency: CurrencySchema.optional(),
  /**
   * A rate typed in by hand (group-currency units per one unit of `currency`). Without it the
   * API looks up the reference rate for the date and answers 503 if the source is down.
   */
  fxRate: FxRateSchema.optional(),
};

/** POST/PUT body of an expense: the split plus the currency it was paid in. */
export const ExpenseBodySchema = ExpenseInputSchema.extend(ForeignCurrencyFields);
export type ExpenseBody = z.infer<typeof ExpenseBodySchema>;

/** Participant id -> amount. */
export const AmountsByParticipantSchema = z.record(z.string(), CentsSchema);

export const ExpenseShareSchema = z.object({
  participantId: z.uuid(),
  paidCents: CentsSchema,
  /** Their share of the bill after tax, tip, fees and discounts. */
  owedCents: CentsSchema,
});
export type ExpenseShare = z.infer<typeof ExpenseShareSchema>;

export const ExpenseSummarySchema = z.object({
  id: z.uuid(),
  version: z.int().min(1),
  description: z.string(),
  category: ExpenseCategorySchema,
  /** The group's currency; `totalCents` and the shares are in it. */
  currency: CurrencySchema,
  spentOn: z.iso.date(),
  payerId: z.uuid(),
  totalCents: CentsSchema,
  shares: z.array(ExpenseShareSchema),
  /** The bill as entered, when it was in another currency (null when in the group's). */
  original: OriginalAmountSchema.nullable(),
  /** The rate `original` was converted with, frozen when saved (null when not converted). */
  fx: FxSnapshotSchema.nullable(),
  /** The recurring schedule that posted it, if any. */
  recurringId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ExpenseSummary = z.infer<typeof ExpenseSummarySchema>;

/** Items and adjustments are in the original currency (`original.currency` when set). */
export const ExpenseDetailSchema = ExpenseSummarySchema.extend({
  items: z.array(
    ExpenseItemInputSchema.extend({
      totalCents: CentsSchema,
      perParticipant: AmountsByParticipantSchema,
    }),
  ),
  adjustments: z.array(
    AdjustmentInputSchema.extend({ perParticipant: AmountsByParticipantSchema }),
  ),
});
export type ExpenseDetail = z.infer<typeof ExpenseDetailSchema>;

export const ExpenseListResponseSchema = z.object({ expenses: z.array(ExpenseSummarySchema) });
export type ExpenseListResponse = z.infer<typeof ExpenseListResponseSchema>;

export const TransferSchema = z.object({
  fromId: z.uuid(),
  toId: z.uuid(),
  amountCents: CentsSchema.positive(),
});
export type Transfer = z.infer<typeof TransferSchema>;

export const BalancesResponseSchema = z.object({
  currency: CurrencySchema,
  /** Positive: the group owes them. Negative: they owe the group. Sums to zero. */
  balances: z.array(z.object({ participantId: z.uuid(), netCents: CentsSchema })),
  /** Fewest payments that settle everyone up. */
  transfers: z.array(TransferSchema),
});
export type BalancesResponse = z.infer<typeof BalancesResponseSchema>;

export const CreateSettlementBodySchema = z
  .object({
    fromId: ParticipantId,
    toId: ParticipantId,
    /** In `currency` minor units (the group's currency unless `currency` says otherwise). */
    amountCents: CentsSchema.positive(),
    note: z.string().trim().max(200).optional(),
    ...ForeignCurrencyFields,
  })
  .refine((b) => b.fromId !== b.toId, { path: ["toId"], message: "Pick two different people" });
export type CreateSettlementBody = z.infer<typeof CreateSettlementBodySchema>;

export const SettlementSchema = z.object({
  id: z.uuid(),
  fromId: z.uuid(),
  toId: z.uuid(),
  /** In the group's currency. */
  amountCents: CentsSchema,
  currency: CurrencySchema,
  /** The payment as entered, when it was in another currency. */
  original: OriginalAmountSchema.nullable(),
  fx: FxSnapshotSchema.nullable(),
  note: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type Settlement = z.infer<typeof SettlementSchema>;

export const SettlementListResponseSchema = z.object({ settlements: z.array(SettlementSchema) });

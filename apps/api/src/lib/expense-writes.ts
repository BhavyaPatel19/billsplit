import { eq } from "drizzle-orm";
import { schema, type Db } from "@billsplit/db";
import type { ExpenseInput } from "@billsplit/contracts";
import { cents, convertAllocation, currencyDigits, SplitError } from "@billsplit/split-engine";
import { fxColumns, type ForeignCurrency } from "./currency.js";
import { badRequest } from "./errors.js";
import { compute } from "./ledger.js";
import { todayUtc } from "./schedule.js";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Split the bill in its own currency, then convert it into the group's.
 *
 * The total is converted once with the snapshot rate and handed out in proportion to each
 * person's share of the original (largest remainder), so the converted shares add up to the
 * converted total exactly, and the payer is credited with exactly that total.
 *
 * @throws ApiError 400 when the input does not compute or names someone not in `active`.
 */
export function computeInGroupCurrency(
  input: ExpenseInput,
  groupCurrency: string,
  foreign: ForeignCurrency | null,
  active?: ReadonlySet<string>,
) {
  const computed = compute(input, foreign?.currency ?? groupCurrency, active);
  const originalTotal = computed.breakdown.total;
  if (!foreign) return { ...computed, totalCents: originalTotal, originalTotalCents: null };

  let converted: ReturnType<typeof convertAllocation>;
  try {
    converted = convertAllocation(
      computed.shares.map((s) => cents(s.owedCents)),
      foreign.snapshot.rate,
      currencyDigits(foreign.currency),
      currencyDigits(groupCurrency),
    );
  } catch (err) {
    if (err instanceof SplitError) throw badRequest(err.message, { code: err.code });
    throw err;
  }
  const { total, parts } = converted;
  const shares = computed.shares.map((s, i) => ({
    participantId: s.participantId,
    paidCents: s.participantId === input.payerId ? total : 0,
    owedCents: parts[i]!,
  }));
  return { ...computed, shares, totalCents: total, originalTotalCents: originalTotal };
}

/**
 * Insert a version (1 for a new expense) with its shares and make it current. Used by the
 * expense routes, the recurring poster and the pantry, so all go through the same split
 * engine checks. Shares are stored in the group's currency; a bill in another currency keeps
 * its original total and the FX snapshot it was converted with.
 *
 * @throws ApiError 400 when the input does not compute or names someone not in `active`.
 */
export async function writeVersion(
  tx: Tx,
  args: {
    expenseId: string;
    version: number;
    body: ExpenseInput;
    /** The group's currency. */
    currency: string;
    /** Set when the amounts in `body` are in another currency. */
    foreign?: ForeignCurrency | null;
    actorId: string | null;
    active: ReadonlySet<string>;
  },
) {
  const stored: ExpenseInput = { ...args.body, spentOn: args.body.spentOn ?? todayUtc() };
  const foreign = args.foreign ?? null;
  const { shares, totalCents, originalTotalCents } = computeInGroupCurrency(
    stored,
    args.currency,
    foreign,
    args.active,
  );
  const [row] = await tx
    .insert(schema.expenseVersions)
    .values({
      expenseId: args.expenseId,
      version: args.version,
      description: stored.description,
      category: stored.category ?? "other",
      currency: args.currency,
      spentOn: stored.spentOn!,
      payerId: stored.payerId,
      totalCents,
      input: stored,
      originalTotalCents,
      ...fxColumns(foreign),
      createdBy: args.actorId,
    })
    .returning({ id: schema.expenseVersions.id });
  await tx.insert(schema.expenseShares).values(shares.map((s) => ({ versionId: row!.id, ...s })));
  await tx
    .update(schema.expenses)
    .set({ currentVersionId: row!.id })
    .where(eq(schema.expenses.id, args.expenseId));
  return {
    facts: {
      description: stored.description,
      totalCents,
      currency: args.currency,
      payerId: stored.payerId,
    },
    involved: [stored.payerId, ...shares.map((s) => s.participantId)],
  };
}

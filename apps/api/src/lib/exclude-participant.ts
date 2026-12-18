import type { ExpenseInput, ExpenseItemInput, SplitInput } from "@billsplit/contracts";
import { allocate, cents } from "@billsplit/split-engine";

/** Removing the participant would leave an item with nobody to pay for it. */
export class OnlyParticipantError extends Error {
  readonly itemName: string;

  constructor(itemName: string) {
    super(`Nobody else is on "${itemName}"`);
    this.name = "OnlyParticipantError";
    this.itemName = itemName;
  }
}

/**
 * A copy of `input` with `participantId` taken off every item's split. Their share of each item
 * goes to the others on that item, so every item still costs the same. Items they were not on,
 * the adjustments and the payer are unchanged (a payer who is excluded still paid).
 *
 * - `equal`, `shares`, `household`: their entry is dropped. If the others on a `shares` item
 *   all have zero shares, they get one share each, so the item stays payable.
 * - `percent`: the rest are rescaled to sum to 100 (equally if they were all 0); any float
 *   rounding difference goes on the largest entry.
 * - `exact`: their cents are spread over the rest in proportion to what each already had
 *   (equally if all had 0), with largest-remainder rounding, so the item total is unchanged.
 *
 * @throws {OnlyParticipantError} when they are the only one on an item.
 */
export function excludeParticipant(input: ExpenseInput, participantId: string): ExpenseInput {
  return {
    ...input,
    items: input.items.map((item) => excludeFromItem(item, participantId)),
    adjustments: input.adjustments.map((a) => ({ ...a })),
  };
}

function excludeFromItem(item: ExpenseItemInput, id: string): ExpenseItemInput {
  const split = item.split;
  const onItem = participantsOf(split).includes(id);
  if (!onItem) return { ...item, split: structuredClone(split) };
  if (participantsOf(split).every((p) => p === id)) throw new OnlyParticipantError(item.name);
  return { ...item, split: withoutParticipant(split, id) };
}

function participantsOf(split: SplitInput): string[] {
  switch (split.kind) {
    case "equal":
      return split.participantIds;
    case "exact":
      return split.amounts.map((a) => a.participantId);
    case "percent":
      return split.percents.map((p) => p.participantId);
    case "shares":
      return split.shares.map((s) => s.participantId);
    case "household":
      return split.residents.map((r) => r.participantId);
  }
}

/** `split` without `id`; the caller has checked that someone else is on it. */
function withoutParticipant(split: SplitInput, id: string): SplitInput {
  switch (split.kind) {
    case "equal":
      return { kind: "equal", participantIds: split.participantIds.filter((p) => p !== id) };
    case "shares": {
      const removed = split.shares.filter((s) => s.participantId === id);
      const rest = split.shares.filter((s) => s.participantId !== id).map((s) => ({ ...s }));
      const restAllZero = rest.every((s) => s.shares === 0);
      const hadShares = removed.some((s) => s.shares > 0);
      return {
        kind: "shares",
        shares: restAllZero && hadShares ? rest.map((s) => ({ ...s, shares: 1 })) : rest,
      };
    }
    case "percent": {
      const rest = split.percents.filter((p) => p.participantId !== id);
      return {
        kind: "percent",
        percents: rescaleTo100(rest.map((p) => p.percent)).map((percent, i) => ({
          participantId: rest[i]!.participantId,
          percent,
        })),
      };
    }
    case "exact": {
      const removed = split.amounts
        .filter((a) => a.participantId === id)
        .reduce((sum, a) => sum + a.amount, 0);
      const rest = split.amounts.filter((a) => a.participantId !== id);
      const existing = rest.map((a) => a.amount);
      const weights = existing.some((a) => a > 0) ? existing : existing.map(() => 1);
      const extra = allocate(cents(removed), weights);
      return {
        kind: "exact",
        amounts: rest.map((a, i) => ({
          participantId: a.participantId,
          amount: a.amount + extra[i]!,
        })),
      };
    }
    case "household":
      return {
        ...split,
        period: { ...split.period },
        residents: split.residents
          .filter((r) => r.participantId !== id)
          .map((r) => structuredClone(r)),
      };
  }
}

/**
 * Scale non-negative `values` so they sum to 100: proportionally, or equally when all are 0.
 * The float rounding difference goes on the largest entry (the first one on a tie).
 */
function rescaleTo100(values: readonly number[]): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  const scaled =
    sum > 0 ? values.map((v) => (v * 100) / sum) : values.map(() => 100 / values.length);
  let largest = 0;
  for (const [i, v] of scaled.entries()) if (v > scaled[largest]!) largest = i;
  const diff = 100 - scaled.reduce((a, b) => a + b, 0);
  scaled[largest] = Math.min(100, Math.max(0, scaled[largest]! + diff));
  return scaled;
}

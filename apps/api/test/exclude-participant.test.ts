import { describe, expect, it } from "vitest";
import {
  ExpenseInputSchema,
  type ExpenseInput,
  type ExpenseItemInput,
  type SplitInput,
} from "@billsplit/contracts";
import { excludeParticipant, OnlyParticipantError } from "../src/lib/exclude-participant.js";
import { compute } from "../src/lib/ledger.js";

const ANA = "00000000-0000-4000-8000-00000000000a";
const BO = "00000000-0000-4000-8000-00000000000b";
const CY = "00000000-0000-4000-8000-00000000000c";
const DEE = "00000000-0000-4000-8000-00000000000d";

function item(
  name: string,
  amountCents: number,
  split: SplitInput,
  quantity = 1,
): ExpenseItemInput {
  return { name, amountCents, quantity, split };
}

function expense(items: ExpenseItemInput[], over: Partial<ExpenseInput> = {}): ExpenseInput {
  return { description: "Dinner", payerId: ANA, items, adjustments: [], ...over };
}

function owed(input: ExpenseInput): Record<string, number> {
  return Object.fromEntries(
    compute(input, "USD").shares.map((s) => [s.participantId, s.owedCents]),
  );
}

/** The engine invariants: `id` owes nothing, the total holds, and nobody else owes less. */
function expectShiftedOnto(before: ExpenseInput, id: string): ExpenseInput {
  const after = excludeParticipant(before, id);
  expect(ExpenseInputSchema.parse(after)).toEqual(after);
  const was = owed(before);
  const now = owed(after);
  expect(now[id] ?? 0).toBe(0);
  const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
  expect(sum(now)).toBe(sum(was));
  for (const [p, cents] of Object.entries(was)) {
    if (p !== id) expect(now[p] ?? 0).toBeGreaterThanOrEqual(cents);
  }
  return after;
}

describe("excludeParticipant", () => {
  it("equal: drops the id", () => {
    const before = expense([item("Pizza", 3000, { kind: "equal", participantIds: [ANA, BO, CY] })]);
    const after = expectShiftedOnto(before, BO);
    expect(after.items[0]!.split).toEqual({ kind: "equal", participantIds: [ANA, CY] });
  });

  it("shares: drops the entry", () => {
    const before = expense([
      item("Wine", 4000, {
        kind: "shares",
        shares: [
          { participantId: ANA, shares: 1 },
          { participantId: BO, shares: 2 },
          { participantId: CY, shares: 3 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, CY);
    expect(after.items[0]!.split).toEqual({
      kind: "shares",
      shares: [
        { participantId: ANA, shares: 1 },
        { participantId: BO, shares: 2 },
      ],
    });
  });

  it("shares: gives the rest one share each when they all had zero", () => {
    const before = expense([
      item("Cake", 1000, {
        kind: "shares",
        shares: [
          { participantId: ANA, shares: 0 },
          { participantId: BO, shares: 0 },
          { participantId: CY, shares: 4 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, CY);
    expect(after.items[0]!.split).toEqual({
      kind: "shares",
      shares: [
        { participantId: ANA, shares: 1 },
        { participantId: BO, shares: 1 },
      ],
    });
  });

  it("percent: rescales the rest proportionally to sum to 100", () => {
    const before = expense([
      item("Sushi", 9000, {
        kind: "percent",
        percents: [
          { participantId: ANA, percent: 20 },
          { participantId: BO, percent: 30 },
          { participantId: CY, percent: 50 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, CY);
    expect(after.items[0]!.split).toEqual({
      kind: "percent",
      percents: [
        { participantId: ANA, percent: 40 },
        { participantId: BO, percent: 60 },
      ],
    });
  });

  it("percent: awkward thirds still sum to exactly 100", () => {
    const before = expense([
      item("Tapas", 1001, {
        kind: "percent",
        percents: [
          { participantId: ANA, percent: 10 },
          { participantId: BO, percent: 10 },
          { participantId: CY, percent: 10 },
          { participantId: DEE, percent: 70 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, DEE);
    const split = after.items[0]!.split;
    if (split.kind !== "percent") throw new Error("expected percent");
    expect(split.percents.reduce((a, p) => a + p.percent, 0)).toBe(100);
    for (const p of split.percents) expect(p.percent).toBeCloseTo(100 / 3, 9);

    const skewed = expense([
      item("Tapas", 1001, {
        kind: "percent",
        percents: [
          { participantId: ANA, percent: 7.3 },
          { participantId: BO, percent: 11.1 },
          { participantId: CY, percent: 13.7 },
          { participantId: DEE, percent: 67.9 },
        ],
      }),
    ]);
    const s2 = expectShiftedOnto(skewed, DEE).items[0]!.split;
    if (s2.kind !== "percent") throw new Error("expected percent");
    expect(s2.percents.reduce((a, p) => a + p.percent, 0)).toBe(100);
  });

  it("percent: splits equally when everyone left had 0", () => {
    const before = expense([
      item("Tea", 900, {
        kind: "percent",
        percents: [
          { participantId: ANA, percent: 0 },
          { participantId: BO, percent: 0 },
          { participantId: CY, percent: 100 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, CY);
    expect(after.items[0]!.split).toEqual({
      kind: "percent",
      percents: [
        { participantId: ANA, percent: 50 },
        { participantId: BO, percent: 50 },
      ],
    });
  });

  it("exact: spreads their cents proportionally and keeps the total", () => {
    const before = expense([
      item("Groceries", 1000, {
        kind: "exact",
        amounts: [
          { participantId: ANA, amount: 200 },
          { participantId: BO, amount: 600 },
          { participantId: CY, amount: 200 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, CY);
    expect(after.items[0]!.split).toEqual({
      kind: "exact",
      amounts: [
        { participantId: ANA, amount: 250 },
        { participantId: BO, amount: 750 },
      ],
    });
  });

  it("exact: 1001 cents across 3 equally when the others had 0", () => {
    const before = expense([
      item("Odd bill", 1001, {
        kind: "exact",
        amounts: [
          { participantId: ANA, amount: 0 },
          { participantId: BO, amount: 0 },
          { participantId: CY, amount: 0 },
          { participantId: DEE, amount: 1001 },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, DEE);
    expect(after.items[0]!.split).toEqual({
      kind: "exact",
      amounts: [
        { participantId: ANA, amount: 334 },
        { participantId: BO, amount: 334 },
        { participantId: CY, amount: 333 },
      ],
    });
  });

  it("exact: awkward proportional remainder conserves every cent", () => {
    const before = expense([
      item("Odd bill", 1001, {
        kind: "exact",
        amounts: [
          { participantId: ANA, amount: 1 },
          { participantId: BO, amount: 1 },
          { participantId: CY, amount: 1 },
          { participantId: DEE, amount: 998 },
        ],
      }),
    ]);
    const split = expectShiftedOnto(before, DEE).items[0]!.split;
    if (split.kind !== "exact") throw new Error("expected exact");
    expect(split.amounts.map((a) => a.amount)).toEqual([334, 334, 333]);
  });

  it("exact: someone with 0 left stays on at 0 when the removed amount is 0", () => {
    const before = expense([
      item("Free", 0, {
        kind: "exact",
        amounts: [
          { participantId: ANA, amount: 0 },
          { participantId: BO, amount: 0 },
        ],
      }),
    ]);
    const after = excludeParticipant(before, BO);
    expect(after.items[0]!.split).toEqual({
      kind: "exact",
      amounts: [{ participantId: ANA, amount: 0 }],
    });
  });

  it("household: drops their resident entry and keeps the rest intact", () => {
    const before = expense([
      item("Rent", 300000, {
        kind: "household",
        basis: "rent",
        period: { from: "2026-11-01", to: "2026-11-30" },
        residents: [
          { participantId: ANA, weight: 1.2 },
          { participantId: BO, movedInOn: "2026-11-10" },
          {
            participantId: CY,
            weight: 0.8,
            away: [{ from: "2026-11-05", to: "2026-11-08" }],
          },
        ],
      }),
    ]);
    const after = expectShiftedOnto(before, BO);
    expect(after.items[0]!.split).toEqual({
      kind: "household",
      basis: "rent",
      period: { from: "2026-11-01", to: "2026-11-30" },
      residents: [
        { participantId: ANA, weight: 1.2 },
        { participantId: CY, weight: 0.8, away: [{ from: "2026-11-05", to: "2026-11-08" }] },
      ],
    });
  });

  it("multi-item: only touches items they were on; adjustments and payer unchanged", () => {
    const pasta = item("Pasta", 1499, { kind: "equal", participantIds: [ANA, CY] });
    const before = expense(
      [
        item("Pizza", 1001, { kind: "equal", participantIds: [ANA, BO, CY] }),
        pasta,
        item(
          "Beer",
          650,
          {
            kind: "shares",
            shares: [
              { participantId: BO, shares: 2 },
              { participantId: CY, shares: 1 },
            ],
          },
          3,
        ),
      ],
      {
        payerId: BO,
        adjustments: [
          { kind: "tax", amountCents: 287, allocation: "proportional" },
          { kind: "tip", amountCents: 600, allocation: "proportional" },
          { kind: "discount", amountCents: 100, allocation: "proportional" },
        ],
      },
    );
    const after = expectShiftedOnto(before, BO);
    expect(after.payerId).toBe(BO);
    expect(after.adjustments).toEqual(before.adjustments);
    expect(after.items[1]).toEqual(pasta);
    expect(after.items[0]!.split).toEqual({ kind: "equal", participantIds: [ANA, CY] });
    expect(after.items[2]!.split).toEqual({
      kind: "shares",
      shares: [{ participantId: CY, shares: 1 }],
    });
    // They still paid the whole bill.
    const shares = compute(after, "USD").shares;
    expect(shares.find((s) => s.participantId === BO)).toMatchObject({ owedCents: 0 });
    expect(shares.find((s) => s.participantId === BO)!.paidCents).toBeGreaterThan(0);
  });

  it("returns the input as-is (but a copy) when they are on no item", () => {
    const before = expense([item("Pizza", 1000, { kind: "equal", participantIds: [ANA, BO] })]);
    const after = excludeParticipant(before, DEE);
    expect(after).toEqual(before);
    expect(after).not.toBe(before);
    expect(after.items[0]!.split).not.toBe(before.items[0]!.split);
  });

  it("throws OnlyParticipantError with the item's name when they are alone on an item", () => {
    const before = expense([
      item("Pizza", 1000, { kind: "equal", participantIds: [ANA, BO] }),
      item("Steak", 3000, { kind: "exact", amounts: [{ participantId: BO, amount: 3000 }] }),
    ]);
    let caught: unknown;
    try {
      excludeParticipant(before, BO);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(OnlyParticipantError);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as OnlyParticipantError).itemName).toBe("Steak");
  });

  it.each<SplitInput>([
    { kind: "equal", participantIds: [BO] },
    { kind: "shares", shares: [{ participantId: BO, shares: 1 }] },
    { kind: "percent", percents: [{ participantId: BO, percent: 100 }] },
    { kind: "exact", amounts: [{ participantId: BO, amount: 0 }] },
    {
      kind: "household",
      basis: "usage",
      period: { from: "2026-11-01", to: "2026-11-30" },
      residents: [{ participantId: BO }],
    },
  ])("throws for a $kind item with only them on it", (split) => {
    const before = expense([item("Solo", 500, split)]);
    expect(() => excludeParticipant(before, BO)).toThrow(OnlyParticipantError);
  });

  it("does not mutate the input", () => {
    const before = expense(
      [
        item("A", 1000, { kind: "equal", participantIds: [ANA, BO, CY] }),
        item("B", 1001, {
          kind: "exact",
          amounts: [
            { participantId: ANA, amount: 1 },
            { participantId: BO, amount: 500 },
            { participantId: CY, amount: 500 },
          ],
        }),
        item("C", 900, {
          kind: "percent",
          percents: [
            { participantId: ANA, percent: 33 },
            { participantId: BO, percent: 33 },
            { participantId: CY, percent: 34 },
          ],
        }),
        item("D", 900, {
          kind: "household",
          basis: "usage",
          period: { from: "2026-11-01", to: "2026-11-30" },
          residents: [{ participantId: ANA }, { participantId: BO, away: [] }],
        }),
      ],
      { adjustments: [{ kind: "tip", amountCents: 100, allocation: "equal" }] },
    );
    const snapshot = structuredClone(before);
    const after = excludeParticipant(before, BO);
    expect(before).toEqual(snapshot);
    after.adjustments[0]!.amountCents = 1;
    expect(before.adjustments[0]!.amountCents).toBe(100);
  });
});

import { describe, expect, it } from "vitest";
import type { Report } from "@billsplit/contracts";
import { standingSentence, summarise } from "./summary";

const B = "00000000-0000-4000-8000-00000000000b";
const H = "00000000-0000-4000-8000-00000000000a";
const M = "00000000-0000-4000-8000-00000000000c";

function person(participantId: string, name: string, p: Partial<Report["people"][number]>) {
  return {
    participantId,
    name,
    paidCents: 0,
    owedCents: 0,
    sentCents: 0,
    receivedCents: 0,
    periodNetCents: 0,
    balanceCents: 0,
    ...p,
  };
}

// Shaped like the Joshua Tree trip: Bhavya paid 272.82, share 137.41, Hetvi paid back 93.48.
const report: Report = {
  groupName: "Joshua Tree",
  currency: "USD",
  from: null,
  to: null,
  generatedAt: "2026-12-18T00:00:00.000Z",
  people: [
    person(B, "Bhavya", {
      paidCents: 27282,
      owedCents: 13741,
      receivedCents: 9348,
      balanceCents: 4193,
    }),
    person(H, "Hetvi", { owedCents: 9348, sentCents: 9348, balanceCents: 0 }),
    person(M, "Meet", { owedCents: 4193, balanceCents: -4193 }),
  ],
  expenses: [],
  payments: [],
  settleUp: [{ fromId: M, toId: B, amountCents: 4193 }],
  totals: { expensesCents: 27282, paymentsCents: 9348 },
};

describe("summarise", () => {
  it("gives my paid, share, received and who still owes me", () => {
    const s = summarise(report, B);
    expect(s.me).toMatchObject({
      paidCents: 27282,
      shareCents: 13741,
      receivedCents: 9348,
      balanceCents: 4193,
      owe: [],
    });
    expect(s.me?.owedBy).toEqual([{ participantId: M, name: "Meet", amountCents: 4193 }]);
    expect(s.totalCents).toBe(27282);
    expect(s.averageShareCents).toBe(Math.round(27282 / 3));
    expect(s.openTransfers).toEqual([
      { fromId: M, toId: B, from: "Meet", to: "Bhavya", amountCents: 4193 },
    ]);
  });

  it("shows what I owe from the debtor's side", () => {
    expect(summarise(report, M).me?.owe).toEqual([
      { participantId: B, name: "Bhavya", amountCents: 4193 },
    ]);
  });

  it("has no personal part for someone outside the report", () => {
    expect(summarise(report, null).me).toBeNull();
  });

  it("names a transfer party who left the group", () => {
    const gone: Report = {
      ...report,
      settleUp: [{ fromId: "00000000-0000-4000-8000-00000000000f", toId: B, amountCents: 5 }],
    };
    expect(summarise(gone, B).openTransfers[0]?.from).toBe("Former member");
  });
});

describe("standingSentence", () => {
  const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
  it("says what is still to come", () => {
    expect(standingSentence(summarise(report, B).me!, fmt)).toBe(
      "You've got back $93.48 so far. $41.93 is still to come.",
    );
  });
  it("says what I owe", () => {
    expect(standingSentence(summarise(report, M).me!, fmt)).toBe("You still owe $41.93.");
  });
  it("says all square", () => {
    expect(standingSentence(summarise(report, H).me!, fmt)).toMatch(/all square/);
  });
});

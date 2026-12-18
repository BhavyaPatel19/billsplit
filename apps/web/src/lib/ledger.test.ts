import { describe, expect, it } from "vitest";
import { byMonth, myNet } from "./ledger";

const ME = "me";
const exp = (spentOn: string, total: number, paid: number, owed: number) => ({
  spentOn,
  totalCents: total,
  shares: [
    { participantId: ME, paidCents: paid, owedCents: owed },
    { participantId: "them", paidCents: total - paid, owedCents: total - owed },
  ],
});

describe("myNet", () => {
  it("is what I paid minus my part, and zero when I am not in the bill", () => {
    expect(myNet(exp("2026-01-02", 1000, 1000, 500), ME)).toBe(500);
    expect(myNet(exp("2026-01-02", 1000, 0, 500), ME)).toBe(-500);
    expect(myNet({ spentOn: "2026-01-02", totalCents: 10, shares: [] }, ME)).toBe(0);
  });
});

describe("byMonth", () => {
  it("groups newest month first with totals and my net per month", () => {
    const blocks = byMonth(
      [
        exp("2026-02-10", 1000, 1000, 500),
        exp("2026-01-20", 600, 0, 300),
        exp("2026-02-01", 400, 0, 200),
      ],
      ME,
    );
    expect(
      blocks.map((b) => [b.month, b.label, b.totalCents, b.myNetCents, b.expenses.length]),
    ).toEqual([
      ["2026-02", "Feb 2026", 1400, 300, 2],
      ["2026-01", "Jan 2026", 600, -300, 1],
    ]);
  });
});

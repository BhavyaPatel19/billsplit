import type { BalancesResponse, GroupSummary } from "@billsplit/contracts";
import { describe, expect, it } from "vitest";
import { buildOverview, waitingTitle } from "./overview";

const ME = "00000000-0000-4000-8000-000000000001";
const THEM = "00000000-0000-4000-8000-000000000002";

function group(id: string, name: string, currency = "USD"): GroupSummary {
  return {
    id,
    name,
    currency,
    memberCount: 2,
    myParticipantId: ME,
    myRole: "member",
    createdAt: "2026-01-01T00:00:00.000Z",
  } as GroupSummary;
}

function bal(net: number, currency = "USD"): BalancesResponse {
  return {
    currency,
    balances: [
      { participantId: ME, netCents: net },
      { participantId: THEM, netCents: -net },
    ],
    transfers: [],
  } as BalancesResponse;
}

describe("buildOverview", () => {
  it("orders debts first, then credits, then settled groups", () => {
    const groups = [
      group("a", "Alpha"),
      group("b", "Bravo"),
      group("c", "Charlie"),
      group("d", "Delta"),
    ];
    const o = buildOverview(
      groups,
      new Map([
        ["a", bal(0)],
        ["b", bal(500)],
        ["c", bal(-200)],
        ["d", bal(1000)],
      ]),
    );
    expect(o.positions.map((p) => p.name)).toEqual(["Charlie", "Delta", "Bravo", "Alpha"]);
    expect(o.settledCount).toBe(1);
  });

  it("never adds currencies together", () => {
    const o = buildOverview(
      [group("a", "Rent"), group("b", "Trip"), group("c", "Home", "INR")],
      new Map([
        ["a", bal(1000)],
        ["b", bal(-250)],
        ["c", bal(-40000, "INR")],
      ]),
    );
    expect(o.totals).toEqual([
      { currency: "INR", owedToMeCents: 0, iOweCents: 40000, netCents: -40000 },
      { currency: "USD", owedToMeCents: 1000, iOweCents: 250, netCents: 750 },
    ]);
  });

  it("marks a group whose balances failed to load as unknown, not settled", () => {
    const o = buildOverview([group("a", "Alpha")], new Map([["a", null]]));
    expect(o.positions[0]).toMatchObject({ netCents: 0, known: false });
    expect(o.totals).toEqual([]);
    expect(o.settledCount).toBe(0);
  });
});

describe("waitingTitle", () => {
  it("agrees with the count", () => {
    expect(waitingTitle(1)).toBe("1 request is waiting for you");
    expect(waitingTitle(2)).toBe("2 requests are waiting for you");
  });
});

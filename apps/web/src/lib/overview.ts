import type { BalancesResponse, GroupSummary } from "@billsplit/contracts";

export interface GroupPosition {
  id: string;
  name: string;
  currency: string;
  memberCount: number;
  /** My net in the group: positive means the group owes me, negative means I owe it. */
  netCents: number;
  /** False when this group's balances could not be loaded. */
  known: boolean;
}

export interface CurrencyTotal {
  currency: string;
  owedToMeCents: number;
  iOweCents: number;
  netCents: number;
}

export interface Overview {
  positions: GroupPosition[];
  totals: CurrencyTotal[];
  settledCount: number;
}

/**
 * My position across groups. Amounts are never added across currencies. Rows that need me to
 * pay come first, then money owed to me, each largest first, then settled groups by name.
 */
export function buildOverview(
  groups: GroupSummary[],
  balances: Map<string, BalancesResponse | null>,
): Overview {
  const raw = groups.map((g) => {
    const b = balances.get(g.id);
    const mine = b?.balances.find((x) => x.participantId === g.myParticipantId);
    return {
      id: g.id,
      name: g.name,
      currency: b?.currency ?? g.currency,
      memberCount: g.memberCount,
      netCents: mine?.netCents ?? 0,
      known: Boolean(b),
    };
  });

  const totalsBy = new Map<string, CurrencyTotal>();
  for (const r of raw) {
    if (r.netCents === 0) continue;
    const t = totalsBy.get(r.currency) ?? {
      currency: r.currency,
      owedToMeCents: 0,
      iOweCents: 0,
      netCents: 0,
    };
    if (r.netCents > 0) t.owedToMeCents += r.netCents;
    else t.iOweCents -= r.netCents;
    t.netCents += r.netCents;
    totalsBy.set(r.currency, t);
  }

  const rank = (r: { netCents: number; known: boolean }) =>
    !r.known ? 3 : r.netCents < 0 ? 0 : r.netCents > 0 ? 1 : 2;
  const positions = [...raw].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Math.abs(b.netCents) - Math.abs(a.netCents) ||
      a.name.localeCompare(b.name),
  );

  const totals = [...totalsBy.values()].sort(
    (a, b) => b.owedToMeCents + b.iOweCents - (a.owedToMeCents + a.iOweCents),
  );
  return { positions, totals, settledCount: raw.filter((r) => r.known && r.netCents === 0).length };
}

/** "1 request is waiting for you", "3 requests are waiting for you". */
export function waitingTitle(count: number): string {
  return count === 1 ? "1 request is waiting for you" : `${count} requests are waiting for you`;
}

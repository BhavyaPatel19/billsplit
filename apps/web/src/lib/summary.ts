import type { Report } from "@billsplit/contracts";

export type Owing = { participantId: string; name: string; amountCents: number };

export type MySummary = {
  /** What I paid for out of my own pocket, and my share of everything. */
  paidCents: number;
  shareCents: number;
  /** Payments: what came back to me, and what I sent to others. */
  receivedCents: number;
  sentCents: number;
  /** Positive: others still owe me this much. Negative: I still owe it. */
  balanceCents: number;
  /** Who still owes me, and whom I still owe, from the fewest-payments plan. */
  owedBy: Owing[];
  owe: Owing[];
};

export type GroupSummary = {
  totalCents: number;
  expenseCount: number;
  /** Everyone's share added up, divided by the people with a share. */
  averageShareCents: number;
  /** Transfers still open, with names, largest first. */
  openTransfers: { fromId: string; toId: string; from: string; to: string; amountCents: number }[];
  me: MySummary | null;
};

export function summarise(
  report: Report,
  myId: string | null,
  formerName = "Former member",
): GroupSummary {
  const nameOf = (pid: string) =>
    report.people.find((p) => p.participantId === pid)?.name ?? formerName;
  const withShare = report.people.filter((p) => p.owedCents > 0);
  const shares = withShare.reduce((s, p) => s + p.owedCents, 0);
  const openTransfers = report.settleUp
    .map((t) => ({
      fromId: t.fromId,
      toId: t.toId,
      from: nameOf(t.fromId),
      to: nameOf(t.toId),
      amountCents: t.amountCents,
    }))
    .sort((a, b) => b.amountCents - a.amountCents);

  const person = myId ? report.people.find((p) => p.participantId === myId) : undefined;
  const me: MySummary | null = person
    ? {
        paidCents: person.paidCents,
        shareCents: person.owedCents,
        receivedCents: person.receivedCents,
        sentCents: person.sentCents,
        balanceCents: person.balanceCents,
        owedBy: report.settleUp
          .filter((t) => t.toId === person.participantId)
          .map((t) => ({
            participantId: t.fromId,
            name: nameOf(t.fromId),
            amountCents: t.amountCents,
          })),
        owe: report.settleUp
          .filter((t) => t.fromId === person.participantId)
          .map((t) => ({
            participantId: t.toId,
            name: nameOf(t.toId),
            amountCents: t.amountCents,
          })),
      }
    : null;

  return {
    totalCents: report.totals.expensesCents,
    expenseCount: report.expenses.length,
    averageShareCents: withShare.length ? Math.round(shares / withShare.length) : 0,
    openTransfers,
    me,
  };
}

/** Did I get back what I put in beyond my share? One plain sentence. */
export function standingSentence(me: MySummary, fmt: (c: number) => string): string {
  if (me.balanceCents > 0) {
    return `You've got back ${fmt(me.receivedCents)} so far. ${fmt(me.balanceCents)} is still to come.`;
  }
  if (me.balanceCents < 0) {
    return `You still owe ${fmt(-me.balanceCents)}.`;
  }
  return "You're all square: you've got back everything you put in beyond your share.";
}

import { monthLabel } from "./insights";

interface ExpenseLike {
  spentOn: string;
  totalCents: number;
  shares: { participantId: string; paidCents: number; owedCents: number }[];
}

export interface MonthBlock<E> {
  /** YYYY-MM */
  month: string;
  label: string;
  totalCents: number;
  /** What this month's bills did to my balance: positive means others owe me more. */
  myNetCents: number;
  expenses: E[];
}

/** My net on one expense: what I paid minus my part of it. */
export function myNet(e: ExpenseLike, me: string): number {
  const mine = e.shares.find((s) => s.participantId === me);
  return mine ? mine.paidCents - mine.owedCents : 0;
}

/** Expenses grouped by calendar month, newest month first, keeping each month's given order. */
export function byMonth<E extends ExpenseLike>(expenses: E[], me: string): MonthBlock<E>[] {
  const blocks = new Map<string, MonthBlock<E>>();
  for (const e of expenses) {
    const month = e.spentOn.slice(0, 7);
    let b = blocks.get(month);
    if (!b) {
      b = { month, label: monthLabel(month), totalCents: 0, myNetCents: 0, expenses: [] };
      blocks.set(month, b);
    }
    b.totalCents += e.totalCents;
    b.myNetCents += myNet(e, me);
    b.expenses.push(e);
  }
  return [...blocks.values()].sort((a, b) => b.month.localeCompare(a.month));
}

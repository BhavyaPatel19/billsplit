import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommentThreadSchema, ExpenseDetailSchema, GroupDetailSchema } from "@billsplit/contracts";
import { ExpenseIcon } from "@/components/ui/expense-icon";
import { SplitRibbon } from "@/components/ui/split-ribbon";
import { describeRate } from "@/lib/fx";
import { CATEGORY_LABELS } from "@/lib/insights";
import { money } from "@/lib/money";
import { seriesBg } from "@/lib/palette";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import { DeleteExpenseButton } from "./delete-button";
import { ExpenseThread } from "./expense-thread";

export const metadata = { title: "Expense · BillSplit" };

const ADJUSTMENT_LABELS = { tax: "Tax", tip: "Tip", discount: "Discount", fee: "Fee" } as const;

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** One receipt line: label, a dotted leader, and the amount on the right. */
function Line({
  label,
  amount,
  sub,
  strong,
}: {
  label: string;
  amount: string;
  sub?: string | undefined;
  strong?: boolean;
}) {
  return (
    <li className="flex flex-col gap-0.5">
      <span className={cn("flex items-baseline gap-2", strong && "text-base font-bold")}>
        <span className="min-w-0 break-words">{label}</span>
        <span
          aria-hidden
          className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-ink/30"
        />
        <span className="shrink-0">{amount}</span>
      </span>
      {sub ? <span className="text-[11px] leading-snug text-slate">{sub}</span> : null}
    </li>
  );
}

export default async function ExpensePage({
  params,
}: {
  params: Promise<{ id: string; expenseId: string }>;
}) {
  const { id, expenseId } = await params;
  const [group, expense, thread] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    serverApi(`/groups/${id}/expenses/${expenseId}`, ExpenseDetailSchema),
    serverApi(`/groups/${id}/expenses/${expenseId}/comments`, CommentThreadSchema),
  ]);
  if (!group || !expense || !thread) notFound();

  const name = (pid: string) => {
    const p = group.participants.find((x) => x.id === pid);
    return p ? (p.isMe ? "You" : p.displayName) : "Former member";
  };
  // Shares are in the group's currency; items and adjustments as entered on the bill.
  const fmt = (n: number) => money(n, expense.currency);
  const original = expense.original;
  const fmtItem = (n: number) => money(n, original?.currency ?? expense.currency);
  const who = (amounts: Record<string, number>) =>
    Object.entries(amounts)
      .filter(([, amount]) => amount !== 0)
      .map(([pid, amount]) => `${name(pid)} ${fmtItem(amount)}`)
      .join(", ");

  const me = group.myParticipantId;
  const mine = expense.shares.find((s) => s.participantId === me);
  const myNet = mine ? mine.paidCents - mine.owedCents : 0;
  const order = new Map(group.participants.map((p, i) => [p.id, i]));
  const shares = [...expense.shares].sort((a, b) => b.owedCents - a.owedCents);
  const names = Object.fromEntries(group.participants.map((p) => [p.id, name(p.id)]));
  const pending = thread.comments.filter(
    (c) => c.kind === "exclusion_request" && c.status === "open" && c.authorId,
  );

  return (
    <div className="flex flex-col gap-8">
      <Link
        href={`/groups/${group.id}`}
        className="inline-flex items-center gap-1 self-start text-sm text-slate hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden /> {group.name}
      </Link>

      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        {/* The bill as it was printed, kept in the receipt's own typewriter voice. */}
        <article
          aria-label={`Receipt for ${expense.description}`}
          className="receipt mx-auto w-full max-w-md bg-surface px-7 py-10 font-mono text-[13px] text-ink shadow-[0_18px_40px_-24px_rgb(0_0_0/0.35)] ring-1 ring-line lg:sticky lg:top-8"
        >
          <header className="flex flex-col items-center gap-1 border-b border-dashed border-ink/25 pb-5 text-center">
            <span className="text-[11px] uppercase tracking-[0.2em] text-slate">{group.name}</span>
            <ExpenseIcon
              description={expense.description}
              category={expense.category}
              size="lg"
              className="my-2"
            />
            <h1 className="font-sans text-2xl font-semibold tracking-tight">
              {expense.description}
            </h1>
            <span className="text-slate">{longDate(expense.spentOn)}</span>
          </header>

          <ul className="flex flex-col gap-3 border-b border-dashed border-ink/25 py-5">
            {expense.items.map((item, i) => (
              <Line
                key={i}
                label={`${item.name}${item.quantity > 1 ? ` ×${item.quantity}` : ""}`}
                amount={fmtItem(item.totalCents)}
                sub={expense.items.length > 1 ? who(item.perParticipant) : undefined}
              />
            ))}
            {expense.adjustments.map((a, i) => (
              <Line
                key={`adj-${i}`}
                label={ADJUSTMENT_LABELS[a.kind]}
                amount={`${a.kind === "discount" ? "−" : ""}${fmtItem(a.amountCents)}`}
                sub={who(a.perParticipant)}
              />
            ))}
          </ul>

          <ul className="flex flex-col gap-2 pt-5">
            <Line
              label="Total"
              amount={
                original ? money(original.amountCents, original.currency) : fmt(expense.totalCents)
              }
              strong
            />
            {original ? (
              <Line label={`In ${expense.currency}`} amount={fmt(expense.totalCents)} />
            ) : null}
          </ul>

          <div className="mt-8 flex justify-center">
            <span className="-rotate-6 rounded-md border-2 border-cobalt px-4 py-1.5 text-center font-sans text-sm font-bold uppercase tracking-[0.18em] text-cobalt">
              Paid by {name(expense.payerId)}
            </span>
          </div>
          {pending.map((c) => (
            <p
              key={c.id}
              className="mt-4 rotate-2 rounded-sm border border-dashed border-debit/60 px-3 py-1.5 text-center text-xs text-debit"
            >
              {name(c.authorId!)} asked to be left out
            </p>
          ))}
        </article>

        <section className="flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-slate">Your part of this bill</p>
            <p className="text-4xl font-semibold tracking-tight sm:text-5xl">
              {mine ? fmt(mine.owedCents) : "Not included"}
            </p>
            <p
              className={cn(
                "text-lg",
                myNet > 0 && "text-credit",
                myNet < 0 && "text-debit",
                myNet === 0 && "text-slate",
              )}
            >
              {myNet > 0
                ? `You covered it, so the others owe you ${fmt(myNet)}.`
                : myNet < 0
                  ? `${name(expense.payerId)} covered it, so you owe ${fmt(-myNet)}.`
                  : mine
                    ? "You paid exactly your part."
                    : "This one doesn't touch your balance."}
            </p>
          </div>

          <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-6">
            <h2 className="font-semibold">How it was split</h2>
            <SplitRibbon
              size="lg"
              label={`${expense.description} split between ${shares.length} people`}
              parts={shares.map((s) => ({
                key: s.participantId,
                label: name(s.participantId),
                value: s.owedCents,
                text: fmt(s.owedCents),
                bg: seriesBg(order.get(s.participantId) ?? 0),
                strong: s.participantId === me,
              }))}
            />
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate">Category</dt>
              <dd className="font-medium">{CATEGORY_LABELS[expense.category]}</dd>
            </div>
            <div>
              <dt className="text-slate">Paid by</dt>
              <dd className="font-medium">{name(expense.payerId)}</dd>
            </div>
            <div>
              <dt className="text-slate">History</dt>
              <dd className="font-medium">
                {expense.version > 1 ? `Edited, version ${expense.version}` : "Original"}
              </dd>
            </div>
          </dl>

          {original && expense.fx ? (
            <p className="text-sm text-slate" data-testid="fx-note">
              Converted to {expense.currency} at{" "}
              {describeRate(expense.fx, original.currency, expense.currency)}. Balances use the{" "}
              {expense.currency} amounts.
            </p>
          ) : null}

          <ExpenseThread
            groupId={group.id}
            expenseId={expense.id}
            thread={thread}
            names={names}
            me={me}
            onTheBill={(mine?.owedCents ?? 0) > 0}
          />

          <div className="border-t border-line pt-6">
            <DeleteExpenseButton groupId={group.id} expenseId={expense.id} />
          </div>
        </section>
      </div>
    </div>
  );
}

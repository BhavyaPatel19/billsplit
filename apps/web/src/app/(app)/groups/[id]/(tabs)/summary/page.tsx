import { ArrowRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssistantStateSchema, GroupDetailSchema, ReportSchema } from "@billsplit/contracts";
import { money } from "@/lib/money";
import { serverApi } from "@/lib/server-api";
import { standingSentence, summarise } from "@/lib/summary";
import { cn } from "@/lib/utils";

export const metadata = { title: "Summary · BillSplit" };

export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [group, report, assistant] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    serverApi(`/groups/${id}/report`, ReportSchema),
    serverApi(`/groups/${id}/assistant`, AssistantStateSchema),
  ]);
  if (!group || !report) notFound();

  const fmt = (c: number) => money(c, report.currency);
  const s = summarise(report, group.myParticipantId);
  const me = s.me;
  const mine = (pid: string) => pid === group.myParticipantId;
  const signed = (c: number) => cn(c > 0 && "text-credit", c < 0 && "text-debit");
  const th = "px-3 py-2 text-left text-xs font-medium text-slate";
  const td = "px-3 py-2.5";

  const panel = "rounded-panel border border-line bg-surface p-5 sm:p-6";
  const panelTitle = "text-lg font-semibold";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">Summary</h2>
          <p className="mt-1 text-slate">
            {s.expenseCount === 1 ? "1 expense" : `${s.expenseCount} expenses`} in{" "}
            {report.groupName}, {fmt(s.totalCents)} in all. That&rsquo;s about{" "}
            {fmt(s.averageShareCents)} for each person with a share.
          </p>
        </div>
        {assistant?.available ? (
          <Link
            href={`/groups/${id}/ask`}
            className="group flex items-center gap-3 rounded-panel border border-line bg-surface px-4 py-3 hover:border-ink/30 focus-visible:outline-2 focus-visible:outline-cobalt"
          >
            <Sparkles className="size-5 text-cobalt" aria-hidden />
            <span>
              <span className="block font-medium">Ask about this group</span>
              <span className="block text-sm text-slate">Questions in your own words</span>
            </span>
            <ArrowRight
              className="size-4 text-slate motion-safe:transition-transform motion-safe:duration-(--d2) group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        ) : null}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {me ? (
          <section aria-labelledby="you" className={cn(panel, "flex flex-col gap-5")}>
            <div>
              <h3 id="you" className={panelTitle}>
                Where you stand
              </h3>
              <p className="mt-2 text-xl leading-snug">{standingSentence(me, fmt)}</p>
            </div>
            <dl className="grid grid-cols-2 overflow-hidden rounded-row border border-line sm:grid-cols-4">
              {[
                ["You paid", me.paidCents],
                ["Your share", me.shareCents],
                ["Paid back to you", me.receivedCents],
                ["You paid back", me.sentCents],
              ].map(([label, c], i) => (
                <div
                  key={label as string}
                  className={cn(
                    "flex flex-col gap-1 border-line bg-paper/50 px-4 py-3",
                    i % 2 === 1 && "border-l",
                    i >= 2 && "border-t sm:border-t-0",
                    i === 2 && "sm:border-l",
                  )}
                >
                  <dt className="text-sm text-slate">{label}</dt>
                  <dd className="text-lg font-semibold tracking-[-0.01em]">{fmt(c as number)}</dd>
                </div>
              ))}
            </dl>
            {me.owedBy.length > 0 || me.owe.length > 0 ? (
              <ul className="flex flex-col divide-y divide-line">
                {me.owedBy.map((o) => (
                  <li key={`in-${o.participantId}`} className="flex justify-between gap-3 py-2">
                    <span>{o.name} owes you</span>
                    <span className="font-semibold text-credit">{fmt(o.amountCents)}</span>
                  </li>
                ))}
                {me.owe.map((o) => (
                  <li key={`out-${o.participantId}`} className="flex justify-between gap-3 py-2">
                    <span>You owe {o.name}</span>
                    <span className="font-semibold text-debit">{fmt(o.amountCents)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section aria-labelledby="open" className={cn(panel, "flex flex-col gap-3")}>
          <h3 id="open" className={panelTitle}>
            Still to settle
          </h3>
          {s.openTransfers.length === 0 ? (
            <p className="text-slate">Nothing. Everyone is settled up.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {s.openTransfers.map((t, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 py-2.5">
                  <span>
                    {mine(t.fromId) ? "You pay" : `${t.from} pays`} {mine(t.toId) ? "you" : t.to}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold",
                      mine(t.fromId) && "text-debit",
                      mine(t.toId) && "text-credit",
                    )}
                  >
                    {fmt(t.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="people" className={cn(panel, "flex flex-col gap-4")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="people" className={panelTitle}>
            Everyone
          </h3>
          <p className="text-sm text-slate">
            Balance is what someone is owed (green) or owes (red) today.
          </p>
        </div>
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full text-sm">
            <thead className="border-y border-line bg-paper/50">
              <tr>
                <th className={cn(th, "pl-5 sm:pl-6")}>Person</th>
                <th className={cn(th, "text-right")}>Paid</th>
                <th className={cn(th, "text-right")}>Share</th>
                <th className={cn(th, "text-right")}>Paid back</th>
                <th className={cn(th, "text-right")}>Got back</th>
                <th className={cn(th, "pr-5 text-right sm:pr-6")}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {report.people.map((p) => (
                <tr key={p.participantId} className="border-b border-line last:border-0">
                  <td className={cn(td, "pl-5 font-medium sm:pl-6")}>
                    {mine(p.participantId) ? "You" : p.name}
                  </td>
                  <td className={cn(td, "text-right")}>{fmt(p.paidCents)}</td>
                  <td className={cn(td, "text-right")}>{fmt(p.owedCents)}</td>
                  <td className={cn(td, "text-right")}>{fmt(p.sentCents)}</td>
                  <td className={cn(td, "text-right")}>{fmt(p.receivedCents)}</td>
                  <td
                    className={cn(
                      td,
                      "pr-5 text-right font-semibold sm:pr-6",
                      signed(p.balanceCents),
                    )}
                  >
                    {fmt(p.balanceCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssistantStateSchema, GroupDetailSchema, ReportSchema } from "@billsplit/contracts";
import { money } from "@/lib/money";
import { serverApi } from "@/lib/server-api";
import { standingSentence, summarise } from "@/lib/summary";
import { cn } from "@/lib/utils";
import { AskBox } from "./ask-box";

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
  const signed = (c: number) => cn("font-mono", c > 0 && "text-credit", c < 0 && "text-debit");
  const th = "px-3 py-2 text-left text-xs font-medium text-slate";
  const td = "px-3 py-2";

  return (
    <div className="flex flex-col gap-10">
      <Link
        href={`/groups/${id}`}
        className="inline-flex items-center gap-1 text-sm text-slate hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden /> {report.groupName}
      </Link>

      <header>
        <h1 className="text-4xl font-semibold tracking-[-0.03em]">Summary</h1>
        <p className="text-slate">
          {s.expenseCount === 1 ? "1 expense" : `${s.expenseCount} expenses`} in {report.groupName},{" "}
          {fmt(s.totalCents)} in all. That&rsquo;s about {fmt(s.averageShareCents)} for each person
          with a share.
        </p>
      </header>

      {me ? (
        <section aria-labelledby="you" className="flex flex-col gap-4">
          <h2 id="you" className="text-xl font-semibold">
            Where you stand
          </h2>
          <p className="text-2xl leading-snug">{standingSentence(me, fmt)}</p>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
            {[
              ["You paid", me.paidCents],
              ["Your share", me.shareCents],
              ["Paid back to you", me.receivedCents],
              ["You paid back", me.sentCents],
            ].map(([label, c]) => (
              <div key={label as string} className="flex flex-col">
                <dt className="text-sm text-slate">{label}</dt>
                <dd className="font-mono text-lg">{fmt(c as number)}</dd>
              </div>
            ))}
          </dl>
          {me.owedBy.length > 0 || me.owe.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {me.owedBy.map((o) => (
                <li key={`in-${o.participantId}`}>
                  {o.name} owes you{" "}
                  <span className="font-mono text-credit">{fmt(o.amountCents)}</span>
                </li>
              ))}
              {me.owe.map((o) => (
                <li key={`out-${o.participantId}`}>
                  You owe {o.name}{" "}
                  <span className="font-mono text-debit">{fmt(o.amountCents)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {assistant?.available ? <AskBox groupId={id} initial={assistant} /> : null}

      <section aria-labelledby="open" className="flex flex-col gap-3">
        <h2 id="open" className="text-xl font-semibold">
          Still to settle
        </h2>
        {s.openTransfers.length === 0 ? (
          <p className="text-slate">Nothing. Everyone is settled up.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {s.openTransfers.map((t, i) => (
              <li key={i}>
                {mine(t.fromId) ? "You pay" : `${t.from} pays`} {mine(t.toId) ? "you" : t.to}{" "}
                <span className="font-mono">{fmt(t.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="people" className="flex flex-col gap-3">
        <h2 id="people" className="text-xl font-semibold">
          Everyone
        </h2>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Person</th>
                <th className={cn(th, "text-right")}>Paid</th>
                <th className={cn(th, "text-right")}>Share</th>
                <th className={cn(th, "text-right")}>Paid back</th>
                <th className={cn(th, "text-right")}>Got back</th>
                <th className={cn(th, "text-right")}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {report.people.map((p) => (
                <tr key={p.participantId} className="border-b border-line last:border-0">
                  <td className={td}>{mine(p.participantId) ? "You" : p.name}</td>
                  <td className={cn(td, "text-right font-mono")}>{fmt(p.paidCents)}</td>
                  <td className={cn(td, "text-right font-mono")}>{fmt(p.owedCents)}</td>
                  <td className={cn(td, "text-right font-mono")}>{fmt(p.sentCents)}</td>
                  <td className={cn(td, "text-right font-mono")}>{fmt(p.receivedCents)}</td>
                  <td className={cn(td, "text-right", signed(p.balanceCents))}>
                    {fmt(p.balanceCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-slate">
          Balance is what someone is owed (green) or owes (red) today.
        </p>
      </section>
    </div>
  );
}

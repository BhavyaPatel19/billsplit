import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GroupDetailSchema, INSIGHTS_MAX_MONTHS, InsightsSchema } from "@billsplit/contracts";
import { SplitRibbon } from "@/components/ui/split-ribbon";
import { CATEGORY_LABELS, insightRange, monthLabel, monthsBack } from "@/lib/insights";
import { money } from "@/lib/money";
import { CATEGORY_BG, seriesBg } from "@/lib/palette";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";

export const metadata = { title: "Insights · BillSplit" };

const inputClass =
  "h-10 rounded-md border border-line bg-surface px-3 text-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-slate";

/** "Nov" for "2026-11", the short label under a chart column. */
function shortMonth(month: string): string {
  return monthLabel(month).split(" ")[0] ?? month;
}

export default async function InsightsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { id } = await params;
  const raw = await searchParams;
  const thisMonth = new Date().toISOString().slice(0, 7);
  // With no range picked, show the last six months: one month alone has no trend to read.
  const range = insightRange(
    raw.from ?? (raw.to ? undefined : monthsBack(thisMonth, 5)),
    raw.to ?? (raw.from ? undefined : thisMonth),
    thisMonth,
    INSIGHTS_MAX_MONTHS,
  );
  const query = new URLSearchParams(range);
  const [group, insights] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    serverApi(`/groups/${id}/insights?${query}`, InsightsSchema),
  ]);
  if (!group || !insights) notFound();

  const fmt = (c: number) => money(c, insights.currency);
  const nameOf = (pid: string, fallback: string) => {
    const p = group.participants.find((x) => x.id === pid);
    return p?.isMe ? "You" : fallback;
  };
  const order = new Map(group.participants.map((p, i) => [p.id, i]));
  const single = insights.from === insights.to;
  const period = single
    ? monthLabel(insights.from)
    : `${monthLabel(insights.from)} to ${monthLabel(insights.to)}`;
  const months = insights.months;
  const average = months.length > 0 ? Math.round(insights.totalCents / months.length) : 0;
  const peak = Math.max(1, ...months.map((m) => m.totalCents));
  const busiest = months.reduce<(typeof months)[number] | null>(
    (best, m) => (best && best.totalCents >= m.totalCents ? best : m),
    null,
  );
  const topCategory = insights.categories[0];
  const me = insights.people.find((p) => p.participantId === group.myParticipantId);
  const th = "px-3 py-2 text-left text-xs font-medium text-slate";
  const td = "px-3 py-2";

  return (
    <div className="flex flex-col gap-10">
      <Link
        href={`/groups/${group.id}`}
        className="inline-flex items-center gap-1 self-start text-sm text-slate hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden /> {group.name}
      </Link>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-sm text-slate">Insights, {period}</h1>
          <p className="text-5xl font-semibold tracking-[-0.03em] sm:text-6xl">
            {fmt(insights.totalCents)}
          </p>
          <p className="text-lg text-slate">
            spent across {insights.count} {insights.count === 1 ? "bill" : "bills"}
            {single ? "" : `, about ${fmt(average)} a month`}.
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-3" method="get">
          <label className={labelClass}>
            From
            <input type="month" name="from" defaultValue={insights.from} className={inputClass} />
          </label>
          <label className={labelClass}>
            To
            <input type="month" name="to" defaultValue={insights.to} className={inputClass} />
          </label>
          <button
            type="submit"
            className="h-10 rounded-md bg-ink px-4 text-sm font-medium text-paper hover:bg-ink/90"
          >
            Show
          </button>
        </form>
      </header>

      {/* Three facts first, the way a phone's weekly summary opens. */}
      <dl className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
        {[
          {
            term: "Your share",
            value: me ? fmt(me.shareCents) : "–",
            note: me ? `You paid ${fmt(me.paidCents)} up front` : "You had no part in these bills",
          },
          {
            term: "Biggest category",
            value: topCategory ? CATEGORY_LABELS[topCategory.category] : "–",
            note: topCategory
              ? `${fmt(topCategory.totalCents)} over ${topCategory.count} ${topCategory.count === 1 ? "bill" : "bills"}`
              : "No bills yet",
          },
          {
            term: single ? "Bills this month" : "Busiest month",
            value: single ? String(insights.count) : busiest ? monthLabel(busiest.month) : "–",
            note: single
              ? `${fmt(insights.totalCents)} in total`
              : busiest
                ? `${fmt(busiest.totalCents)} over ${busiest.count} ${busiest.count === 1 ? "bill" : "bills"}`
                : "No bills yet",
          },
        ].map((f) => (
          <div key={f.term} className="flex flex-col gap-1 bg-surface p-5">
            <dt className="text-sm text-slate">{f.term}</dt>
            <dd className="text-2xl font-semibold tracking-tight">{f.value}</dd>
            <dd className="text-sm text-slate">{f.note}</dd>
          </div>
        ))}
      </dl>

      {single ? null : (
        <section
          aria-labelledby="months-heading"
          className="flex flex-col gap-6 rounded-lg border border-line bg-surface p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="months-heading" className="font-semibold">
              Month by month
            </h2>
            <p className="flex items-center gap-2 text-xs text-slate">
              <span aria-hidden className="w-5 border-t-2 border-dashed border-ink/50" />
              Monthly average, {fmt(average)}
            </p>
          </div>

          {/* Columns stacked by category; the table below carries the same numbers in text. */}
          <div aria-hidden className="relative h-64">
            <div
              className="absolute inset-x-0 z-10 border-t-2 border-dashed border-ink/50"
              style={{ bottom: `calc(32px + 224px * ${average / peak})` }}
            />
            <div className="flex h-full items-stretch gap-2 sm:gap-3">
              {months.map((m) => (
                <div key={m.month} className="group flex min-w-0 flex-1 flex-col items-center">
                  <div className="flex w-full flex-1 flex-col justify-end">
                    <div
                      className="relative flex w-full flex-col-reverse rounded-t-md"
                      style={{ height: `${(m.totalCents / peak) * 100}%` }}
                    >
                      <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-ink opacity-0 transition-opacity group-hover:opacity-100">
                        {fmt(m.totalCents)}
                      </span>
                      {m.categories.map((c) => (
                        <span
                          key={c.category}
                          className={cn(
                            "w-full border-t border-surface first:rounded-b-none last:rounded-t-md",
                            CATEGORY_BG[c.category],
                          )}
                          style={{ flexGrow: c.totalCents, flexBasis: 0 }}
                        />
                      ))}
                    </div>
                  </div>
                  <span className="mt-2 h-6 text-xs text-slate">{shortMonth(m.month)}</span>
                </div>
              ))}
            </div>
          </div>

          <SplitRibbon
            label={`Spending by category, ${period}`}
            parts={insights.categories.map((c) => ({
              key: c.category,
              label: `${CATEGORY_LABELS[c.category]} (${c.count})`,
              value: c.totalCents,
              text: fmt(c.totalCents),
              bg: CATEGORY_BG[c.category],
            }))}
          />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-6">
          <div>
            <h2 className="font-semibold">Each person&apos;s share</h2>
            <p className="text-sm text-slate">
              What each person&apos;s part of the bills came to, whoever paid up front.
            </p>
          </div>
          {insights.people.length === 0 ? (
            <p className="text-sm text-slate">No one yet.</p>
          ) : (
            <SplitRibbon
              label={`Each person's share, ${period}`}
              parts={insights.people.map((p) => ({
                key: p.participantId,
                label: nameOf(p.participantId, p.name),
                value: p.shareCents,
                text: fmt(p.shareCents),
                bg: seriesBg(order.get(p.participantId) ?? 0),
                strong: p.participantId === group.myParticipantId,
              }))}
            />
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-6">
          <div>
            <h2 className="font-semibold">Who fronted the money</h2>
            <p className="text-sm text-slate">
              Paid up front compared with their share. Above their share means others owe them.
            </p>
          </div>
          <ul className="flex flex-col gap-3 text-sm">
            {insights.people.map((p) => {
              const diff = p.paidCents - p.shareCents;
              return (
                <li key={p.participantId} className="flex items-baseline justify-between gap-3">
                  <span
                    className={cn(p.participantId === group.myParticipantId && "font-semibold")}
                  >
                    {nameOf(p.participantId, p.name)}
                  </span>
                  <span className="text-right">
                    <span className="text-slate">paid {fmt(p.paidCents)}</span>
                    <span
                      className={cn(
                        "ml-2 font-medium",
                        diff > 0 && "text-credit",
                        diff < 0 && "text-debit",
                        diff === 0 && "text-slate",
                      )}
                    >
                      {diff > 0 ? `+${fmt(diff)}` : diff < 0 ? `−${fmt(-diff)}` : "even"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {single ? null : (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">The numbers</h2>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Month</th>
                  <th className={cn(th, "text-right")}>Bills</th>
                  <th className={cn(th, "text-right")}>Total</th>
                  {insights.people.map((p) => (
                    <th key={p.participantId} className={cn(th, "text-right")}>
                      {nameOf(p.participantId, p.name)}
                    </th>
                  ))}
                  <th className={th}>Top category</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => {
                  const share = new Map(m.people.map((p) => [p.participantId, p.shareCents]));
                  const top = m.categories[0];
                  return (
                    <tr key={m.month} className="border-b border-line last:border-0">
                      <td className={cn(td, "whitespace-nowrap")}>{monthLabel(m.month)}</td>
                      <td className={cn(td, "text-right")}>{m.count}</td>
                      <td className={cn(td, "text-right font-medium")}>{fmt(m.totalCents)}</td>
                      {insights.people.map((p) => (
                        <td key={p.participantId} className={cn(td, "text-right text-slate")}>
                          {fmt(share.get(p.participantId) ?? 0)}
                        </td>
                      ))}
                      <td className={cn(td, "whitespace-nowrap")}>
                        {top ? `${CATEGORY_LABELS[top.category]} ${fmt(top.totalCents)}` : "–"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

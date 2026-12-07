import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GroupDetailSchema, INSIGHTS_MAX_MONTHS, InsightsSchema } from "@billsplit/contracts";
import { Card } from "@/components/ui/card";
import { CATEGORY_LABELS, insightRange, monthLabel } from "@/lib/insights";
import { money } from "@/lib/money";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";

export const metadata = { title: "Insights · BillSplit" };

const inputClass =
  "h-10 rounded-md border border-zinc-300 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400";

/** A labelled horizontal bar, as wide as its share of the largest value. */
function BarRow({
  label,
  value,
  max,
  text,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <li className="grid grid-cols-[minmax(6rem,10rem)_1fr_7.5rem] items-center gap-3 text-sm">
      <span className="truncate">{label}</span>
      <span className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden>
        <span
          className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="text-right font-mono tabular-nums">{text}</span>
    </li>
  );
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
  const range = insightRange(
    raw.from,
    raw.to,
    new Date().toISOString().slice(0, 7),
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
  const maxShare = Math.max(0, ...insights.people.map((p) => p.shareCents));
  const maxCategory = Math.max(0, ...insights.categories.map((c) => c.totalCents));
  const single = insights.from === insights.to;
  const period = single
    ? monthLabel(insights.from)
    : `${monthLabel(insights.from)} to ${monthLabel(insights.to)}`;
  const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-zinc-500";
  const td = "px-3 py-2";

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/groups/${group.id}`}
        className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:underline dark:text-zinc-400"
      >
        <ArrowLeft className="size-4" aria-hidden /> {group.name}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Insights</h1>
        <p className="text-sm text-zinc-500">
          {period} · {insights.count} {insights.count === 1 ? "bill" : "bills"} ·{" "}
          {fmt(insights.totalCents)}
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className={labelClass}>
          From month
          <input type="month" name="from" defaultValue={insights.from} className={inputClass} />
        </label>
        <label className={labelClass}>
          To month
          <input type="month" name="to" defaultValue={insights.to} className={inputClass} />
        </label>
        <button
          type="submit"
          className="h-10 rounded-md bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          Update
        </button>
        <p className="text-xs text-zinc-500">Up to {INSIGHTS_MAX_MONTHS} months.</p>
      </form>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">Each person&apos;s share</h2>
          {insights.people.length === 0 ? (
            <p className="text-sm text-zinc-500">No one yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {insights.people.map((p) => (
                <BarRow
                  key={p.participantId}
                  label={nameOf(p.participantId, p.name)}
                  value={p.shareCents}
                  max={maxShare}
                  text={fmt(p.shareCents)}
                />
              ))}
            </ul>
          )}
          <p className="text-xs text-zinc-500">
            What each person&apos;s part of the bills came to, whoever paid up front.
          </p>
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">By category</h2>
          {insights.categories.length === 0 ? (
            <p className="text-sm text-zinc-500">No bills in this period.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {insights.categories.map((c) => (
                <BarRow
                  key={c.category}
                  label={`${CATEGORY_LABELS[c.category]} (${c.count})`}
                  value={c.totalCents}
                  max={maxCategory}
                  text={fmt(c.totalCents)}
                />
              ))}
            </ul>
          )}
        </Card>
      </div>

      {single ? null : (
        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">Month by month</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800">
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
                {insights.months.map((m) => {
                  const share = new Map(m.people.map((p) => [p.participantId, p.shareCents]));
                  const top = m.categories[0];
                  return (
                    <tr key={m.month} className="border-b border-zinc-100 dark:border-zinc-800/60">
                      <td className={cn(td, "whitespace-nowrap")}>{monthLabel(m.month)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{m.count}</td>
                      <td className={cn(td, "text-right font-mono tabular-nums")}>
                        {fmt(m.totalCents)}
                      </td>
                      {insights.people.map((p) => (
                        <td
                          key={p.participantId}
                          className={cn(
                            td,
                            "text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400",
                          )}
                        >
                          {fmt(share.get(p.participantId) ?? 0)}
                        </td>
                      ))}
                      <td className={td}>
                        {top ? `${CATEGORY_LABELS[top.category]} ${fmt(top.totalCents)}` : "–"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

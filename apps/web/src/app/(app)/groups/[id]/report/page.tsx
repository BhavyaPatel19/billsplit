import { ArrowLeft, Download } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportSchema } from "@billsplit/contracts";
import { money } from "@/lib/money";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import { PrintButton } from "./print-button";
import { LogoMark } from "@/components/ui/logo-mark";

export const metadata = { title: "Move-out report · BillSplit" };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { id } = await params;
  const { from, to } = await searchParams;
  const query = new URLSearchParams();
  if (from && DATE_RE.test(from)) query.set("from", from);
  if (to && DATE_RE.test(to)) query.set("to", to);
  const qs = query.size ? `?${query}` : "";
  const report = await serverApi(`/groups/${id}/report${qs}`, ReportSchema);
  if (!report) notFound();

  const fmt = (c: number) => money(c, report.currency);
  const name = (pid: string) =>
    report.people.find((p) => p.participantId === pid)?.name ?? "Former member";
  const signed = (c: number) =>
    cn("font-mono tabular-nums", c > 0 && "text-credit", c < 0 && "text-debit");
  const th = "px-3 py-2 text-left text-xs font-medium text-slate";
  const td = "px-3 py-2";

  return (
    <div className="flex flex-col gap-6 print:gap-4">
      <Link
        href={`/groups/${id}`}
        className="inline-flex items-center gap-1 text-sm text-slate hover:underline print:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden /> {report.groupName}
      </Link>
      <div className="print:hidden">
        <h1 className="text-4xl font-semibold tracking-[-0.03em]">Move-out report</h1>
        <p className="text-slate">
          A statement of everything shared in {report.groupName}. Print it, or send the CSV to your
          landlord or flatmates.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3 print:hidden" method="get">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate">
          From (lease start)
          <input
            type="date"
            name="from"
            defaultValue={report.from ?? ""}
            className="h-10 rounded-md border border-line bg-surface px-3 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate">
          To (move-out)
          <input
            type="date"
            name="to"
            defaultValue={report.to ?? ""}
            className="h-10 rounded-md border border-line bg-surface px-3 text-sm"
          />
        </label>
        <button
          type="submit"
          className="h-10 rounded-md bg-ink px-4 text-sm font-medium text-paper"
        >
          Update
        </button>
        <div className="ml-auto flex flex-wrap gap-2">
          <a
            href={`/api/groups/${id}/report.csv${qs}`}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-line bg-surface px-4 text-sm font-medium hover:bg-paper"
          >
            <Download className="size-4" aria-hidden /> CSV
          </a>
          <PrintButton />
        </div>
      </form>

      {/* The statement itself: one document, ruled like a bank statement, that prints as is. */}
      <article className="flex flex-col gap-10 rounded-lg bg-surface p-6 ring-1 ring-line sm:p-10 print:p-0 print:ring-0">
        <header className="flex flex-col gap-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <LogoMark />
              BillSplit
            </span>
            <dl className="text-right text-sm">
              <dt className="text-slate">Statement period</dt>
              <dd className="font-medium">
                {report.from || report.to
                  ? `${report.from ?? "The start"} to ${report.to ?? "today"}`
                  : "Whole history"}
              </dd>
              <dt className="mt-1 text-slate">Prepared</dt>
              <dd className="font-medium">{report.generatedAt.slice(0, 10)}</dd>
            </dl>
          </div>
          <h2 className="text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
            {report.groupName}
          </h2>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md bg-line sm:grid-cols-4">
            {[
              ["Shared spending", fmt(report.totals.expensesCents)],
              ["Bills", String(report.expenses.length)],
              ["Paid back", fmt(report.totals.paymentsCents)],
              ["Payments", String(report.payments.length)],
            ].map(([term, value]) => (
              <div key={term} className="flex flex-col gap-1 bg-paper p-4">
                <dt className="text-xs text-slate">{term}</dt>
                <dd className="text-xl font-semibold tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        <section className="flex flex-col gap-3 border-t-2 border-ink pt-6">
          <h2 className="text-lg font-semibold">Final balances</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Person</th>
                  <th className={cn(th, "text-right")}>Paid</th>
                  <th className={cn(th, "text-right")}>Share</th>
                  <th className={cn(th, "text-right")}>Sent</th>
                  <th className={cn(th, "text-right")}>Received</th>
                  <th className={cn(th, "text-right")}>Balance today</th>
                </tr>
              </thead>
              <tbody>
                {report.people.map((p) => (
                  <tr key={p.participantId} className="border-b border-line/60">
                    <td className={td}>{p.name}</td>
                    <td className={cn(td, "text-right font-mono tabular-nums")}>
                      {fmt(p.paidCents)}
                    </td>
                    <td className={cn(td, "text-right font-mono tabular-nums")}>
                      {fmt(p.owedCents)}
                    </td>
                    <td className={cn(td, "text-right font-mono tabular-nums")}>
                      {fmt(p.sentCents)}
                    </td>
                    <td className={cn(td, "text-right font-mono tabular-nums")}>
                      {fmt(p.receivedCents)}
                    </td>
                    <td className={cn(td, "text-right", signed(p.balanceCents))}>
                      {p.balanceCents > 0 ? "gets back " : p.balanceCents < 0 ? "owes " : ""}
                      {fmt(Math.abs(p.balanceCents))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate">
            Paid, share, sent and received cover the period above. The balance is today&apos;s,
            across all time, which is what settling up is based on.
          </p>
          {report.settleUp.length > 0 ? (
            <div className="text-sm">
              <h3 className="mb-1 font-semibold">To settle up</h3>
              <ul className="flex flex-col gap-0.5">
                {report.settleUp.map((t) => (
                  <li key={`${t.fromId}-${t.toId}`}>
                    {name(t.fromId)} pays {name(t.toId)}{" "}
                    <span className="font-mono font-medium tabular-nums">{fmt(t.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-credit">Everyone is settled up.</p>
          )}
        </section>

        <section className="flex flex-col gap-3 border-t-2 border-ink pt-6">
          <h2 className="text-lg font-semibold">
            Expenses ({report.expenses.length}, {fmt(report.totals.expensesCents)})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Date</th>
                  <th className={th}>What</th>
                  <th className={th}>Paid by</th>
                  <th className={cn(th, "text-right")}>Total</th>
                  {report.people.map((p) => (
                    <th key={p.participantId} className={cn(th, "text-right")}>
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.expenses.map((e) => (
                  <tr key={e.id} className="border-b border-line/60">
                    <td className={cn(td, "whitespace-nowrap")}>{e.spentOn}</td>
                    <td className={td}>{e.description}</td>
                    <td className={td}>{name(e.payerId)}</td>
                    <td className={cn(td, "text-right font-mono tabular-nums")}>
                      {fmt(e.totalCents)}
                    </td>
                    {report.people.map((p) => (
                      <td
                        key={p.participantId}
                        className={cn(td, "text-right font-mono tabular-nums text-slate")}
                      >
                        {e.shares[p.participantId] ? fmt(e.shares[p.participantId]!) : "–"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col gap-3 border-t-2 border-ink pt-6">
          <h2 className="text-lg font-semibold">
            Payments ({report.payments.length}, {fmt(report.totals.paymentsCents)})
          </h2>
          {report.payments.length === 0 ? (
            <p className="text-sm text-slate">No payments in this period.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {report.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2">
                  <span>
                    <span className="text-slate">{p.on}</span> {name(p.fromId)} paid {name(p.toId)}
                    {p.note ? <span className="text-slate">, {p.note}</span> : null}
                  </span>
                  <span className="font-mono tabular-nums">{fmt(p.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </article>
    </div>
  );
}

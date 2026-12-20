import { ScanLine, Search } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GroupDetailSchema, SearchResponseSchema } from "@billsplit/contracts";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { ExpenseIcon } from "@/components/ui/expense-icon";
import { ICON_LABELS, iconByKey } from "@/lib/expense-icon";
import { memberAvatar } from "@/lib/identity";
import { CATEGORY_LABELS, isIsoDate } from "@/lib/insights";
import { money } from "@/lib/money";
import { filterHits, parseCategory } from "@/lib/search-filter";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";

export const metadata = { title: "Search · BillSplit" };

const inputClass =
  "h-10 rounded-md border border-line bg-surface px-3 text-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-slate";

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    q?: string | string[];
    from?: string;
    to?: string;
    kind?: string;
    cat?: string;
  }>;
}) {
  const { id } = await params;
  const raw = await searchParams;
  // URL params are untrusted: keep only what the API accepts so a bad link shows the form.
  const q = (Array.isArray(raw.q) ? raw.q[0] : raw.q)?.trim().slice(0, 200) ?? "";
  let from = isIsoDate(raw.from) ? raw.from : "";
  let to = isIsoDate(raw.to) ? raw.to : "";
  if (from && to && from > to) [from, to] = [to, from];

  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  const asked = query.size > 0;

  const [group, results] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    asked
      ? serverApi(`/groups/${id}/search?${query}`, SearchResponseSchema)
      : Promise.resolve(null),
  ]);
  if (!group || (asked && !results)) notFound();

  const name = (pid: string) => {
    const p = group.participants.find((x) => x.id === pid);
    return p ? (p.isMe ? "You" : p.displayName) : "Former member";
  };
  const total = results ? results.expenses.length + results.receipts.length : 0;
  const filtered = results
    ? filterHits(results.expenses, {
        kind: typeof raw.kind === "string" ? raw.kind : null,
        category: parseCategory(raw.cat),
      })
    : null;
  const category = parseCategory(raw.cat);
  /** The current search with one filter changed; null clears it. */
  const withFilter = (key: "kind" | "cat", value: string | null) => {
    const next = new URLSearchParams(query);
    const keep = { kind: filtered?.kind ?? null, cat: category, [key]: value };
    if (keep.kind) next.set("kind", keep.kind);
    if (keep.cat) next.set("cat", keep.cat);
    return `?${next.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-3xl font-semibold tracking-[-0.03em]">Search</h2>

      <form className="flex flex-wrap items-end gap-3" method="get" role="search">
        <label className={`${labelClass} relative w-full`}>
          <span className="sr-only">Words (store, bill or item)</span>
          <Search
            className="pointer-events-none absolute left-5 top-1/2 size-6 -translate-y-1/2 text-slate"
            aria-hidden
          />
          <input
            type="search"
            name="q"
            defaultValue={q}
            maxLength={200}
            placeholder="Bananas, Costco, rent…"
            className="h-16 w-full rounded-xl border border-line bg-surface pl-14 pr-5 text-xl font-medium text-ink shadow-[0_10px_30px_-18px_rgb(0_0_0/0.3)] placeholder:font-normal placeholder:text-slate/70 focus:border-cobalt focus:outline-none focus:ring-4 focus:ring-cobalt/15"
            autoFocus
          />
        </label>
        <label className={labelClass}>
          From
          <input type="date" name="from" defaultValue={from} className={inputClass} />
        </label>
        <label className={labelClass}>
          To
          <input type="date" name="to" defaultValue={to} className={inputClass} />
        </label>
        <button
          type="submit"
          className="inline-flex h-10 items-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-paper"
        >
          <Search className="size-4" aria-hidden /> Search
        </button>
      </form>

      {!results ? (
        <p className="text-sm text-slate">
          Type a word or pick dates. Every word has to match, and the start of a word is enough:
          &ldquo;banan&rdquo; finds &ldquo;Organic bananas&rdquo;.
        </p>
      ) : total === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-12 text-center text-sm text-slate">
          <Search className="size-8 text-slate" aria-hidden />
          Nothing matched. Try fewer words or a wider date range.
        </Card>
      ) : (
        <div className="flex flex-col gap-8">
          <p className="text-sm text-slate" aria-live="polite">
            {results.expenses.length} {results.expenses.length === 1 ? "expense" : "expenses"},{" "}
            {results.receipts.length} {results.receipts.length === 1 ? "receipt" : "receipts"}
            {results.truncated ? " (showing the newest; narrow the search to see older ones)" : ""}
          </p>

          {filtered && results.expenses.length > 1 ? (
            <nav aria-label="Filter expenses" className="flex flex-col gap-2">
              {filtered.kinds.length > 1 ? (
                <ul className="flex flex-wrap gap-2">
                  <li>
                    <Chip href={withFilter("kind", null)} active={!filtered.kind}>
                      Every kind
                    </Chip>
                  </li>
                  {filtered.kinds.map(({ value, count }) => {
                    const { Icon } = iconByKey(value);
                    return (
                      <li key={value}>
                        <Chip
                          href={withFilter("kind", filtered.kind === value ? null : value)}
                          active={filtered.kind === value}
                        >
                          <Icon className="size-3.5" aria-hidden />
                          {ICON_LABELS[value] ?? value}
                          <span className="text-current/60">{count}</span>
                        </Chip>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {filtered.categories.length > 1 || category ? (
                <ul className="flex flex-wrap gap-2">
                  <li>
                    <Chip href={withFilter("cat", null)} active={!category}>
                      Every category
                    </Chip>
                  </li>
                  {filtered.categories.map(({ value, count }) => (
                    <li key={value}>
                      <Chip
                        href={withFilter("cat", category === value ? null : value)}
                        active={category === value}
                      >
                        {CATEGORY_LABELS[value]}
                        <span className="text-current/60">{count}</span>
                      </Chip>
                    </li>
                  ))}
                </ul>
              ) : null}
            </nav>
          ) : null}

          {filtered && filtered.visible.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">Expenses</h2>
              <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
                {filtered.visible.map((e) => {
                  const payer = memberAvatar(group.participants, e.payerId);
                  return (
                    <li key={e.id}>
                      <Link
                        href={`/groups/${group.id}/expenses/${e.id}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt active:scale-[.99] motion-safe:transition-[background-color,transform] motion-safe:duration-(--d1)"
                      >
                        <span className="relative">
                          <ExpenseIcon description={e.description} category={e.category} />
                          {payer ? (
                            <span className="absolute -bottom-1.5 -right-1.5 rounded-full bg-surface ring-2 ring-surface">
                              <Avatar
                                name={payer.name}
                                tone={payer.tone}
                                size="xs"
                                className="flex"
                              />
                            </span>
                          ) : null}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{e.description}</p>
                          <p className="text-xs text-slate">
                            {name(e.payerId)} paid, {e.spentOn}, {CATEGORY_LABELS[e.category]}
                          </p>
                          {e.matchedItems.length > 0 ? (
                            <p className="truncate text-xs text-slate">
                              Items: {e.matchedItems.join(", ")}
                            </p>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-sm">{money(e.totalCents, e.currency)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {results.receipts.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">Scanned receipts</h2>
              <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
                {results.receipts.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/groups/${group.id}/receipts/${r.id}`}
                      className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-paper"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                          <ScanLine className="size-3.5 shrink-0 text-slate" aria-hidden />
                          <span className="truncate">{r.merchant ?? "Unnamed store"}</span>
                        </p>
                        <p className="text-xs text-slate">
                          {r.date}
                          {r.status === "needs_review" ? " · needs review" : ""}
                        </p>
                        {r.matchedItems.length > 0 ? (
                          <p className="truncate text-xs text-slate">
                            Items: {r.matchedItems.join(", ")}
                          </p>
                        ) : null}
                      </div>
                      {r.totalCents !== null ? (
                        <span className="shrink-0 font-mono text-sm tabular-nums">
                          {money(
                            r.totalCents,
                            r.currency && /^[A-Z]{3}$/.test(r.currency)
                              ? r.currency
                              : group.currency,
                          )}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
        active
          ? "border-ink bg-ink text-paper"
          : "border-line bg-surface text-ink hover:border-ink/40",
      )}
    >
      {children}
    </Link>
  );
}

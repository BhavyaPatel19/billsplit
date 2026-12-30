"use client";

import { ExternalLink, Plus, ReceiptText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ExpenseDetailSchema,
  FxQuoteSchema,
  HouseholdSplitSchema,
  RecurringExpenseSchema,
  type ExpenseCategory,
  type FxSnapshot,
  type ProrationBasis,
  type GroupDetail,
  type HouseholdSplitInput,
  type Receipt,
  type ReceiptClaim,
} from "@billsplit/contracts";
import { currencyDigits } from "@billsplit/split-engine";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, ApiClientError } from "@/lib/api-client";
import { CATEGORY_OPTIONS } from "@/lib/insights";
import {
  evaluateDraft,
  evenPercents,
  monthOf,
  receiptCurrency,
  receiptToExpenseDraft,
  type ExpenseDraft,
  type LineDraft,
  type SplitDraft,
} from "@/lib/expense-draft";
import { currencyOptions, describeRate, parseRate, previewConversion } from "@/lib/fx";
import { money } from "@/lib/money";
import { seriesBg } from "@/lib/palette";
import { REPEAT_OPTIONS, toRecurringBody, type RepeatChoice } from "@/lib/recurring";
import { cn } from "@/lib/utils";

const inputClass =
  "h-10 w-full rounded-md border border-line bg-surface px-3 text-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25";

let keyCounter = 0;
const newKey = () => `line-${++keyCounter}`;

export function ExpenseForm({
  group,
  initialReceipt = null,
  initialClaims = [],
}: {
  group: GroupDetail;
  initialReceipt?: Receipt | null;
  /** What people already claimed on the receipt; those lines start with those people. */
  initialClaims?: ReceiptClaim[];
}) {
  const claimedLines = new Set(initialClaims.map((c) => c.itemIndex)).size;
  const router = useRouter();
  const everyone = group.participants.map((p) => p.id);
  const nameOf = useMemo(
    () => new Map(group.participants.map((p) => [p.id, p.isMe ? "You" : p.displayName])),
    [group.participants],
  );
  // Same colour per person as on the expense page and in Insights.
  const order = useMemo(
    () => new Map(group.participants.map((p, i) => [p.id, i])),
    [group.participants],
  );
  const newLine = (): LineDraft => ({
    key: newKey(),
    name: "",
    amount: "",
    quantity: "1",
    split: { kind: "equal", people: everyone, values: {} },
  });

  const [draft, setDraft] = useState<ExpenseDraft>(() =>
    initialReceipt?.ocr
      ? receiptToExpenseDraft(initialReceipt, group, newKey, initialClaims)
      : {
          mode: "simple",
          description: "",
          spentOn: new Date().toISOString().slice(0, 10),
          payerId: group.myParticipantId,
          amount: "",
          split: { kind: "equal", people: everyone, values: {} },
          lines: [newLine()],
          tax: "",
          tip: "",
          fee: "",
          discount: "",
        },
  );
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [repeat, setRepeat] = useState<RepeatChoice>("none");
  const [repeatUntil, setRepeatUntil] = useState("");
  const repeating = repeat !== "none";

  // The currency the amounts are typed in. Repeating bills post in the group's currency.
  const [pickedCurrency, setPickedCurrency] = useState(() =>
    receiptCurrency(initialReceipt, group),
  );
  const currency = repeating ? group.currency : pickedCurrency;
  const foreign = currency !== group.currency;
  const digits = currencyDigits(currency);

  const result = useMemo(() => evaluateDraft(draft, currency, digits), [draft, currency, digits]);

  // The reference rate the API will save with (fetched through the API: the CSP keeps the
  // browser on its own origin), or a rate typed in by hand.
  const quoteKey = foreign ? `${currency}:${draft.spentOn}` : null;
  const [quote, setQuote] = useState<{ key: string; fx?: FxSnapshot; error?: string } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualRate, setManualRate] = useState("");
  useEffect(() => {
    if (!quoteKey) return;
    let cancelled = false;
    const query = new URLSearchParams({ from: currency });
    if (draft.spentOn) query.set("on", draft.spentOn);
    api(`/groups/${group.id}/fx?${query}`, FxQuoteSchema)
      .then(({ rate, source, asOf }) => {
        if (!cancelled) setQuote({ key: quoteKey, fx: { rate, source, asOf } });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setQuote({
            key: quoteKey,
            error: err instanceof ApiClientError ? err.message : "Could not look up the rate",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [quoteKey, currency, draft.spentOn, group.id]);
  const currentQuote = quote && quote.key === quoteKey ? quote : null;
  const manualOn = foreign && (manualOpen || Boolean(currentQuote?.error));
  const typedRate = manualOn ? parseRate(manualRate) : null;
  const fx: FxSnapshot | null = !foreign
    ? null
    : manualOn
      ? typedRate
        ? { rate: typedRate, source: "manual", asOf: draft.spentOn }
        : null
      : (currentQuote?.fx ?? null);
  const converted =
    fx && result.ok ? previewConversion(result.totals, fx.rate, currency, group.currency) : null;
  const set = (patch: Partial<ExpenseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    }));

  // "Split by household": the API builds the split from room weights, move dates and trips.
  const householdOn = draft.mode === "simple" && Boolean(draft.household?.on);
  const [basis, setBasis] = useState<ProrationBasis>("rent");
  const [period, setPeriod] = useState(() => monthOf(draft.spentOn || todayIso()));
  useEffect(() => {
    if (!householdOn) return;
    let cancelled = false;
    const query = new URLSearchParams({ basis, from: period.from, to: period.to });
    api(`/groups/${group.id}/household/split?${query}`, HouseholdSplitSchema)
      .then((split) => {
        if (!cancelled) set({ household: { on: true, split } });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          set({
            household: {
              on: true,
              split: null,
              error: err instanceof ApiClientError ? err.message : "Could not load the household",
            },
          });
      });
    return () => {
      cancelled = true;
    };
  }, [householdOn, basis, period.from, period.to, group.id]);

  const submit = async () => {
    setTouched(true);
    if (!result.ok) return;
    if (foreign && !fx) {
      setServerError(
        manualOn
          ? "Enter the exchange rate, like 1.08"
          : "Still looking up the exchange rate. Try again in a moment.",
      );
      return;
    }
    setSubmitting(true);
    setServerError(null);
    try {
      if (repeating) await createRecurring();
      else await fetchCreate();
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : "Could not save the expense");
      setSubmitting(false);
    }
  };

  const fetchCreate = async () => {
    if (!result.ok) return;
    const res = await fetch(`/api/groups/${group.id}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
      body: JSON.stringify({
        ...result.input,
        ...(foreign ? { currency } : {}),
        ...(foreign && fx?.source === "manual" ? { fxRate: fx.rate } : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      // The rate source went down between the preview and the save: offer a typed-in rate.
      if (res.status === 503 || res.status === 422) setManualOpen(true);
      throw new ApiClientError(res.status, body.error ?? "Could not save the expense");
    }
    const expense = ExpenseDetailSchema.parse(await res.json());
    router.push(`/groups/${group.id}/expenses/${expense.id}`);
    router.refresh();
  };

  /** A repeating bill is saved as a schedule; the first posting is created if it is due. */
  const createRecurring = async () => {
    if (!result.ok) return;
    const body = toRecurringBody(result.input, repeat, repeatUntil);
    if (!body) return;
    await api(`/groups/${group.id}/recurring`, RecurringExpenseSchema, { body });
    router.push(`/groups/${group.id}#recurring`);
    router.refresh();
  };

  const receiptCurrencyMismatch =
    initialReceipt?.ocr?.currency && receiptCurrency(initialReceipt, group) !== group.currency;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        {initialReceipt ? (
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {initialReceipt.thumbnailUrl ? (
                  // Presigned S3/RustFS URLs vary per host and expire quickly, so bypass next/image.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={initialReceipt.thumbnailUrl}
                    alt="Receipt preview"
                    className="size-12 rounded border border-line object-cover"
                  />
                ) : (
                  <div className="flex size-12 items-center justify-center rounded border border-line bg-paper text-slate">
                    <ReceiptText className="size-5" aria-hidden />
                  </div>
                )}
                <div className="text-sm">
                  <p className="font-medium">
                    Prefilled from {initialReceipt.ocr?.merchant ?? "scanned receipt"}
                  </p>
                  <p className="text-xs text-slate">
                    {claimedLines > 0
                      ? `${claimedLines} of ${initialReceipt.ocr?.items.length ?? 0} lines start with the people who claimed them. Check the rest.`
                      : "Tap people on each item to claim what they had."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Link
                  href={`/groups/${group.id}/receipts/${initialReceipt.id}`}
                  className="inline-flex items-center font-medium text-cobalt hover:underline pointer-coarse:min-h-11"
                >
                  Review receipt
                </Link>
                {initialReceipt.imageUrl ? (
                  <a
                    href={initialReceipt.imageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-slate hover:underline dark:text-slate pointer-coarse:min-h-11"
                  >
                    Image <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : null}
              </div>
            </div>
            {initialReceipt.status === "needs_review" ? (
              <Alert tone="error">
                Totals on this receipt did not fully match (
                {initialReceipt.ocr?.reconciliation.reason ?? "check line items"}). Review it
                carefully before saving.
              </Alert>
            ) : null}
            {receiptCurrencyMismatch ? (
              <Alert tone="info">
                This receipt is in {receiptCurrency(initialReceipt, group)} and the group uses{" "}
                {group.currency}. It is saved in {receiptCurrency(initialReceipt, group)} and
                converted at the reference rate for its date; balances use the converted amount.
              </Alert>
            ) : null}
          </Card>
        ) : null}
        <Card className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              What was it?
              <input
                className={inputClass}
                placeholder="Groceries, dinner, Wi-Fi bill"
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
                autoFocus
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {repeating ? "First date" : "Date"}
              <input
                type="date"
                className={inputClass}
                value={draft.spentOn}
                onChange={(e) => set({ spentOn: e.target.value })}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium sm:max-w-xs">
            Category
            <select
              className={inputClass}
              value={draft.category ?? "other"}
              onChange={(e) => set({ category: e.target.value as ExpenseCategory })}
            >
              {CATEGORY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {initialReceipt ? null : (
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Repeat
                <select
                  className={inputClass}
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value as RepeatChoice)}
                >
                  {REPEAT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              {repeating ? (
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Until (optional)
                  <input
                    type="date"
                    className={inputClass}
                    value={repeatUntil}
                    min={draft.spentOn}
                    onChange={(e) => setRepeatUntil(e.target.value)}
                  />
                </label>
              ) : null}
              {repeating ? (
                <p className="text-xs text-slate sm:col-span-2">
                  Posted automatically on each date with the same split. You can pause, skip or stop
                  it from the group page.
                </p>
              ) : null}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Paid by
              <select
                className={inputClass}
                value={draft.payerId}
                onChange={(e) => set({ payerId: e.target.value })}
              >
                {group.participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {nameOf.get(p.id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Currency
              <select
                className={inputClass}
                value={currency}
                disabled={repeating}
                title={repeating ? "Repeating bills are in the group's currency" : undefined}
                onChange={(e) => {
                  setPickedCurrency(e.target.value);
                  setManualOpen(false);
                  setManualRate("");
                }}
              >
                {currencyOptions(group.currency).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {foreign ? (
            <FxPanel
              from={currency}
              to={group.currency}
              fx={fx}
              loading={!currentQuote && !manualOn}
              error={currentQuote?.error ?? null}
              manualOn={manualOn}
              manualRate={manualRate}
              onManualRate={setManualRate}
              onManual={(on) => {
                setManualOpen(on);
                if (!on) setManualRate("");
              }}
              canUseReference={!currentQuote?.error}
            />
          ) : null}
          <div className="flex gap-1 rounded-lg bg-line/60 p-1 text-sm" role="tablist">
            {(["simple", "itemized"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={draft.mode === mode}
                onClick={() => set({ mode })}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 font-medium pointer-coarse:min-h-11",
                  draft.mode === mode ? "bg-surface" : "text-slate",
                )}
              >
                {mode === "simple" ? "One amount" : "Item by item"}
              </button>
            ))}
          </div>
        </Card>

        {draft.mode === "simple" ? (
          <Card className="flex flex-col gap-4">
            {/* The amount is the one thing everyone checks, so it gets the size of a price tag. */}
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Amount ({currency})
              <span className="relative flex items-center">
                <span
                  aria-hidden
                  className="pointer-events-none absolute left-5 text-2xl font-semibold text-slate"
                >
                  {currency}
                </span>
                <input
                  inputMode="decimal"
                  className="h-20 w-full rounded-xl border border-line bg-surface pl-20 pr-5 text-5xl font-semibold tracking-[-0.03em] text-ink placeholder:text-line focus:border-cobalt focus:outline-none focus:ring-4 focus:ring-cobalt/15"
                  placeholder="0.00"
                  value={draft.amount}
                  onChange={(e) => set({ amount: e.target.value })}
                />
              </span>
            </label>
            <div
              className="flex gap-1 rounded-lg bg-line/60 p-1 text-xs"
              role="tablist"
              aria-label="How to split"
            >
              {([false, true] as const).map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  role="tab"
                  aria-selected={householdOn === on}
                  onClick={() =>
                    set({ household: on ? { on: true, split: null } : { on: false, split: null } })
                  }
                  className={cn(
                    "flex-1 rounded-md px-3 py-1.5 font-medium pointer-coarse:min-h-11",
                    householdOn === on ? "bg-surface" : "text-slate",
                  )}
                >
                  {on ? "By household (rent, utilities)" : "Pick people"}
                </button>
              ))}
            </div>
            {householdOn ? (
              <HouseholdOptions
                groupId={group.id}
                basis={basis}
                onBasis={setBasis}
                period={period}
                onPeriod={setPeriod}
                split={draft.household?.split ?? null}
                nameOf={nameOf}
              />
            ) : (
              <SplitEditor
                draft={draft.split}
                onChange={(split) => set({ split })}
                everyone={everyone}
                nameOf={nameOf}
                kinds={["equal", "exact", "percent", "shares"]}
              />
            )}
          </Card>
        ) : (
          <>
            {draft.lines.map((line, i) => (
              <Card key={line.key} className="flex flex-col gap-3">
                {/* On a phone the name takes the first row, so it has room to be read. */}
                <div className="grid grid-cols-[minmax(0,1fr)_4rem_auto] items-end gap-2 sm:grid-cols-[1fr_7rem_4rem_auto]">
                  <label className="col-span-full flex flex-col gap-1 text-xs font-medium text-slate sm:col-span-1">
                    Item
                    <input
                      className={inputClass}
                      placeholder={`Item ${i + 1}`}
                      value={line.name}
                      onChange={(e) => setLine(line.key, { name: e.target.value })}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate">
                    Price
                    <input
                      inputMode="decimal"
                      className={inputClass}
                      placeholder="0.00"
                      value={line.amount}
                      onChange={(e) => setLine(line.key, { amount: e.target.value })}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate">
                    Qty
                    <input
                      inputMode="numeric"
                      className={inputClass}
                      value={line.quantity}
                      onChange={(e) => setLine(line.key, { quantity: e.target.value })}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label="Remove item"
                    disabled={draft.lines.length === 1}
                    onClick={() => set({ lines: draft.lines.filter((l) => l.key !== line.key) })}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
                <SplitEditor
                  draft={line.split}
                  onChange={(split) => setLine(line.key, { split })}
                  everyone={everyone}
                  nameOf={nameOf}
                  meId={group.myParticipantId}
                  kinds={["equal", "percent"]}
                  compact
                />
              </Card>
            ))}
            <Button
              type="button"
              variant="secondary"
              onClick={() => set({ lines: [...draft.lines, newLine()] })}
            >
              <Plus className="size-4" aria-hidden /> Add item
            </Button>
            <Card className="grid gap-3 sm:grid-cols-4">
              {(["tax", "tip", "fee", "discount"] as const).map((k) => (
                <label
                  key={k}
                  className="flex flex-col gap-1 text-xs font-medium capitalize text-slate"
                >
                  {k}
                  <input
                    inputMode="decimal"
                    className={inputClass}
                    placeholder="0.00"
                    value={draft[k]}
                    onChange={(e) => set({ [k]: e.target.value })}
                  />
                </label>
              ))}
              <p className="text-xs text-slate sm:col-span-4">
                Tax, tip, fees and discounts are shared in proportion to what each person had.
              </p>
            </Card>
          </>
        )}
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
        <Card className="flex flex-col gap-3">
          <h2 className="font-medium">Who owes what</h2>
          {result.ok ? (
            <>
              {/* The bill as one bar, cut into each person's part; the list below has the numbers. */}
              <div aria-hidden className="flex h-4 w-full gap-0.5 overflow-hidden rounded-md">
                {Object.entries(result.totals)
                  .filter(([, amount]) => amount > 0)
                  .map(([pid, amount]) => (
                    <span
                      key={pid}
                      className={cn(
                        "h-full min-w-1 transition-[flex-grow] duration-300",
                        seriesBg(order.get(pid) ?? 0),
                      )}
                      style={{ flexGrow: amount, flexBasis: 0 }}
                    />
                  ))}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm">
                {Object.entries(result.totals).map(([pid, amount]) => (
                  <li key={pid} className="flex justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={cn("size-2.5 rounded-sm", seriesBg(order.get(pid) ?? 0))}
                      />
                      {nameOf.get(pid)}
                    </span>
                    <span className="text-right font-mono">
                      {money(amount, currency)}
                      {converted ? (
                        <span className="block text-xs text-slate">
                          {money(converted.perPerson[pid] ?? 0, group.currency)}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between border-t border-line pt-2 text-sm font-medium">
                <span>Total</span>
                <span className="text-right font-mono">
                  {money(result.total, currency)}
                  {converted ? (
                    <span className="block text-xs" data-testid="converted-total">
                      = {money(converted.total, group.currency)}
                    </span>
                  ) : null}
                </span>
              </div>
              {foreign ? (
                <p className="text-xs text-slate">
                  {fx
                    ? `Balances use ${group.currency}. ${describeRate(fx, currency, group.currency)}.`
                    : `Balances use ${group.currency}; the converted amounts appear once there is a rate.`}
                </p>
              ) : null}
            </>
          ) : (
            <p className={cn("text-sm", touched ? "text-debit" : "text-slate")}>{result.error}</p>
          )}
        </Card>
        {serverError ? <Alert tone="error">{serverError}</Alert> : null}
        <Button size="lg" onClick={submit} loading={submitting} disabled={!result.ok && touched}>
          {repeating ? "Save recurring expense" : "Save expense"}
        </Button>
      </aside>
    </div>
  );
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** The rate a foreign-currency bill is converted with: the reference rate, or one typed in. */
function FxPanel({
  from,
  to,
  fx,
  loading,
  error,
  manualOn,
  manualRate,
  onManualRate,
  onManual,
  canUseReference,
}: {
  from: string;
  to: string;
  fx: FxSnapshot | null;
  loading: boolean;
  error: string | null;
  manualOn: boolean;
  manualRate: string;
  onManualRate: (rate: string) => void;
  onManual: (on: boolean) => void;
  canUseReference: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-paper p-3 text-sm" data-testid="fx-panel">
      {manualOn ? (
        <>
          {error ? <p className="text-debit">{error}</p> : null}
          <label className="flex flex-col gap-1 text-xs font-medium text-slate">
            {`${to} for 1 ${from}`}
            <input
              inputMode="decimal"
              className={inputClass}
              placeholder="1.08"
              value={manualRate}
              onChange={(e) => onManualRate(e.target.value)}
            />
          </label>
          {canUseReference ? (
            <button
              type="button"
              className="self-start text-xs font-medium text-cobalt hover:underline"
              onClick={() => onManual(false)}
            >
              Use the reference rate
            </button>
          ) : null}
        </>
      ) : loading ? (
        <p className="text-slate">Looking up the {from} rate…</p>
      ) : fx ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{describeRate(fx, from, to)}</span>
          <button
            type="button"
            className="text-xs font-medium text-cobalt hover:underline"
            onClick={() => onManual(true)}
          >
            Enter a rate instead
          </button>
        </div>
      ) : null}
      <p className="text-xs text-slate">
        The rate is saved with the expense, so its {to} amount never changes later.
      </p>
    </div>
  );
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

function HouseholdOptions({
  groupId,
  basis,
  onBasis,
  period,
  onPeriod,
  split,
  nameOf,
}: {
  groupId: string;
  basis: ProrationBasis;
  onBasis: (b: ProrationBasis) => void;
  period: { from: string; to: string };
  onPeriod: (p: { from: string; to: string }) => void;
  split: HouseholdSplitInput | null;
  nameOf: Map<string, string>;
}) {
  const length = daysBetween(period.from, period.to);
  const daysFor = (r: HouseholdSplitInput["residents"][number]) => {
    const from = r.movedInOn && r.movedInOn > period.from ? r.movedInOn : period.from;
    const to = r.movedOutOn && r.movedOutOn < period.to ? r.movedOutOn : period.to;
    const there = Math.max(0, daysBetween(from, to));
    if (basis === "rent") return there;
    const away = (r.away ?? []).reduce((n, a) => n + daysBetween(a.from, a.to), 0);
    return Math.max(0, there - away);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate">
          Kind of bill
          <select
            className={inputClass}
            value={basis}
            onChange={(e) => onBasis(e.target.value as ProrationBasis)}
          >
            <option value="rent">Rent: by room and days living there</option>
            <option value="usage">Utilities: by days at home</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate">
          Covers from
          <input
            type="date"
            className={inputClass}
            value={period.from}
            onChange={(e) => e.target.value && onPeriod({ ...period, from: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate">
          to
          <input
            type="date"
            className={inputClass}
            value={period.to}
            min={period.from}
            onChange={(e) => e.target.value && onPeriod({ ...period, to: e.target.value })}
          />
        </label>
      </div>
      {split ? (
        <ul className="flex flex-col gap-1 text-sm">
          {split.residents.map((r) => (
            <li key={r.participantId} className="flex justify-between gap-3">
              <span>{nameOf.get(r.participantId) ?? "Someone"}</span>
              <span className="text-xs text-slate">
                {daysFor(r)} of {length} days
                {basis === "rent" && r.weight !== undefined ? `, room weight ${r.weight}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-slate">
        {basis === "rent"
          ? "Bigger rooms pay more, and anyone who moved in or out pays for the days they lived there. Trips don't change rent."
          : "Each person pays for the days they were home, so trips come off."}{" "}
        <Link
          href={`/groups/${groupId}#household`}
          className="font-medium text-cobalt hover:underline"
        >
          Edit rooms, move dates and trips
        </Link>
        . Repeating household bills use each period&apos;s details automatically.
      </p>
    </div>
  );
}

const KIND_LABEL: Record<SplitDraft["kind"], string> = {
  equal: "Equally",
  exact: "Exact amounts",
  percent: "Percent",
  shares: "Shares",
};

function SplitEditor({
  draft,
  onChange,
  everyone,
  nameOf,
  meId,
  kinds,
  compact = false,
}: {
  draft: SplitDraft;
  onChange: (d: SplitDraft) => void;
  everyone: string[];
  nameOf: Map<string, string>;
  meId?: string;
  kinds: Array<SplitDraft["kind"]>;
  compact?: boolean;
}) {
  const applyPeople = (people: string[]) =>
    onChange({
      ...draft,
      people,
      values: draft.kind === "percent" ? evenPercents(people) : draft.values,
    });
  const toggle = (pid: string) => {
    const people = draft.people.includes(pid)
      ? draft.people.filter((p) => p !== pid)
      : everyone.filter((p) => p === pid || draft.people.includes(p));
    applyPeople(people);
  };
  const allSelected = everyone.length > 0 && draft.people.length === everyone.length;
  const onlyMeSelected =
    meId !== undefined && draft.people.length === 1 && draft.people[0] === meId;
  const setKind = (kind: SplitDraft["kind"]) =>
    onChange({
      ...draft,
      kind,
      values:
        kind === "percent"
          ? evenPercents(draft.people)
          : kind === "shares"
            ? Object.fromEntries(draft.people.map((p) => [p, "1"]))
            : {},
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate">
          {compact ? "Who had it" : "Split between"}
        </span>
        {everyone.map((pid) => {
          const on = draft.people.includes(pid);
          return (
            <button
              key={pid}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(pid)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:min-h-11",
                on ? "border-ink bg-ink text-paper" : "border-line text-slate hover:border-slate",
              )}
            >
              {nameOf.get(pid)}
            </button>
          );
        })}
        {compact ? (
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyPeople(everyone)}
              className={cn(
                "rounded px-2 py-0.5 text-xs font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:px-3",
                allSelected ? "bg-ink text-paper" : "text-slate hover:bg-line/60 dark:text-slate",
              )}
            >
              Everyone
            </button>
            {meId ? (
              <button
                type="button"
                onClick={() => applyPeople([meId])}
                className={cn(
                  "rounded px-2 py-0.5 text-xs font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:px-3",
                  onlyMeSelected
                    ? "bg-ink text-paper"
                    : "text-slate hover:bg-line/60 dark:text-slate",
                )}
              >
                Just me
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1 text-xs">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              "rounded px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:px-3",
              draft.kind === k
                ? "bg-ink text-paper"
                : "text-slate hover:bg-line/60 dark:text-slate",
            )}
          >
            {k === "percent" && compact ? "Custom % (a bite)" : KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {draft.kind !== "equal" && draft.people.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {draft.people.map((pid) => (
            <label key={pid} className="flex items-center gap-2 text-sm">
              <span className="w-24 truncate">{nameOf.get(pid)}</span>
              <input
                inputMode="decimal"
                className={cn(inputClass, "h-9")}
                value={draft.values[pid] ?? ""}
                onChange={(e) =>
                  onChange({ ...draft, values: { ...draft.values, [pid]: e.target.value } })
                }
                aria-label={`${KIND_LABEL[draft.kind]} for ${nameOf.get(pid)}`}
              />
              <span className="w-6 text-xs text-slate">
                {draft.kind === "percent" ? "%" : draft.kind === "shares" ? "×" : ""}
              </span>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

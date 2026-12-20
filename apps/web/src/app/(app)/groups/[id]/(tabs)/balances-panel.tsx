"use client";

import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SettlementSchema, type BalancesResponse, type GroupDetail } from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api-client";
import { memberAvatar } from "@/lib/identity";
import { money } from "@/lib/money";
import { cn } from "@/lib/utils";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function BalancesPanel({
  group,
  balances,
}: {
  group: GroupDetail;
  balances: BalancesResponse;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The payment just marked: it gets the "Paid" stamp, then folds away before the refresh.
  const [paid, setPaid] = useState<string | null>(null);
  const [folding, setFolding] = useState(false);
  const me = group.myParticipantId;
  const name = (pid: string) => {
    const p = group.participants.find((x) => x.id === pid);
    return p ? (p.isMe ? "You" : p.displayName) : "Someone";
  };
  const fmt = (n: number) => money(n, balances.currency);
  const face = (pid: string, size: "xs" | "sm") => {
    const a = memberAvatar(group.participants, pid);
    return a ? <Avatar name={a.name} tone={a.tone} size={size} /> : null;
  };

  const record = async (fromId: string, toId: string, amountCents: number) => {
    const key = `${fromId}-${toId}-${amountCents}`;
    setBusy(key);
    setError(null);
    try {
      await api(`/groups/${group.id}/settlements`, SettlementSchema, {
        body: { fromId, toId, amountCents },
      });
      setPaid(key);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        await wait(700); // the stamp lands and sits for a moment
        setFolding(true);
        await wait(320); // the row folds away
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not record the payment");
    } finally {
      setBusy(null);
    }
  };

  const people = [...balances.balances].sort((a, b) => b.netCents - a.netCents);
  // Payments I am part of come first: they are the ones I can act on.
  const transfers = [...balances.transfers].sort(
    (a, b) =>
      Number(b.fromId === me || b.toId === me) - Number(a.fromId === me || a.toId === me) ||
      b.amountCents - a.amountCents,
  );

  return (
    <section
      aria-labelledby="balances-heading"
      className="grid overflow-hidden rounded-panel border border-line bg-surface md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-cols-1"
    >
      <div className="flex flex-col gap-3 p-5">
        <h2 id="balances-heading" className="font-semibold">
          Where everyone stands
        </h2>
        <ul className="flex flex-col divide-y divide-line">
          {people.map((b) => (
            <li
              key={b.participantId}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span
                className={cn(
                  "flex min-w-0 items-center gap-2.5",
                  b.participantId === me && "font-semibold",
                )}
              >
                {face(b.participantId, "sm")}
                <span className="truncate">{name(b.participantId)}</span>
              </span>
              <span
                className={cn(
                  "shrink-0",
                  b.netCents > 0 && "text-credit",
                  b.netCents < 0 && "text-debit",
                  b.netCents === 0 && "text-slate",
                )}
              >
                {b.netCents > 0
                  ? `gets back ${fmt(b.netCents)}`
                  : b.netCents < 0
                    ? `owes ${fmt(-b.netCents)}`
                    : `settled, ${fmt(0)}`}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div
        id="settle-up"
        className="flex scroll-mt-24 flex-col gap-3 border-t border-line bg-paper/60 p-5 md:border-l md:border-t-0 lg:border-l-0 lg:border-t"
      >
        <p className="sr-only" aria-live="polite">
          {paid ? "Payment recorded." : ""}
        </p>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {transfers.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-credit">
            <CheckCircle2 className="size-4" aria-hidden /> Everyone is settled up.
          </p>
        ) : (
          <>
            <div>
              <h3 className="font-semibold">Settle up</h3>
              <p className="text-xs text-slate">
                {transfers.length} {transfers.length === 1 ? "payment clears" : "payments clear"}{" "}
                every balance. Pay however you like, then mark it here.
              </p>
            </div>
            <ul className="flex flex-col">
              {transfers.map((t) => {
                const key = `${t.fromId}-${t.toId}-${t.amountCents}`;
                const mine = t.fromId === me || t.toId === me;
                const stamped = paid === key;
                return (
                  <li
                    key={key}
                    className={cn(
                      "grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-(--d3) motion-safe:ease-(--ease-snap)",
                      stamped && folding ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
                    )}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div
                        className={cn(
                          "relative mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border px-3 py-2 text-sm",
                          mine ? "border-line bg-surface" : "border-transparent",
                        )}
                      >
                        <span className="flex min-w-0 flex-col gap-1">
                          <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5",
                                t.fromId === me && "font-semibold",
                              )}
                            >
                              {face(t.fromId, "xs")}
                              {name(t.fromId)}
                            </span>
                            <ArrowRight className="size-3.5 text-slate" aria-label="pays" />
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5",
                                t.toId === me && "font-semibold",
                              )}
                            >
                              {face(t.toId, "xs")}
                              {name(t.toId)}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "text-[15px] font-semibold",
                              t.fromId === me && "text-debit",
                              t.toId === me && "text-credit",
                            )}
                          >
                            {fmt(t.amountCents)}
                          </span>
                        </span>
                        {stamped ? (
                          <span
                            aria-hidden
                            className="-rotate-[9deg] rounded-md border-2 border-credit px-2.5 py-0.5 text-lg font-bold tracking-[-0.01em] text-credit motion-safe:animate-[stamp-in_var(--d3)_var(--ease-spring)_both]"
                          >
                            Paid
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busy === key}
                            disabled={busy !== null && busy !== key}
                            onClick={() => record(t.fromId, t.toId, t.amountCents)}
                          >
                            Mark as paid
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

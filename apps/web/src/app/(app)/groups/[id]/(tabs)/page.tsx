import { MessageCircle, Plus, Receipt, Repeat, ScanLine, UserMinus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ActivityListResponseSchema,
  BalancesResponseSchema,
  ExpenseListResponseSchema,
  GroupThreadsResponseSchema,
  GroupDetailSchema,
  HouseholdResponseSchema,
  PantryListResponseSchema,
  ReceiptListResponseSchema,
  RecurringListResponseSchema,
} from "@billsplit/contracts";
import { BalanceSlip } from "@/components/ui/balance-slip";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { ExpenseIcon } from "@/components/ui/expense-icon";
import { fetchMeta } from "@/lib/api";
import { memberAvatar } from "@/lib/identity";
import { byMonth, myNet } from "@/lib/ledger";
import { money } from "@/lib/money";
import { serverApi } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import { ActivityPanel } from "./activity-panel";
import { BalancesPanel } from "./balances-panel";
import { HouseholdPanel } from "./household-panel";
import { MembersPanel } from "./members-panel";
import { PantryPanel } from "./pantry-panel";
import { ReceiptsPanel } from "./receipts-panel";
import { RecurringPanel } from "./recurring-panel";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const group = await serverApi(`/groups/${id}`, GroupDetailSchema);
  return { title: group ? `${group.name} · BillSplit` : "Group · BillSplit" };
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [
    group,
    list,
    balances,
    receiptList,
    activity,
    recurring,
    household,
    pantry,
    meta,
    threads,
  ] = await Promise.all([
    serverApi(`/groups/${id}`, GroupDetailSchema),
    serverApi(`/groups/${id}/expenses`, ExpenseListResponseSchema),
    serverApi(`/groups/${id}/balances`, BalancesResponseSchema),
    serverApi(`/groups/${id}/receipts`, ReceiptListResponseSchema),
    serverApi(`/groups/${id}/activity?limit=15`, ActivityListResponseSchema),
    serverApi(`/groups/${id}/recurring`, RecurringListResponseSchema),
    serverApi(`/groups/${id}/household`, HouseholdResponseSchema),
    serverApi(`/groups/${id}/pantry`, PantryListResponseSchema),
    fetchMeta(),
    serverApi(`/groups/${id}/threads`, GroupThreadsResponseSchema),
  ]);
  if (
    !group ||
    !list ||
    !balances ||
    !receiptList ||
    !activity ||
    !recurring ||
    !household ||
    !pantry
  )
    notFound();

  const name = (pid: string) => {
    const p = group.participants.find((x) => x.id === pid);
    return p ? (p.isMe ? "You" : p.displayName) : "Former member";
  };
  const me = group.myParticipantId;
  const myBalance = balances.balances.find((b) => b.participantId === me)?.netCents ?? 0;
  const spentCents = list.expenses.reduce((sum, e) => sum + e.totalCents, 0);
  const months = byMonth(list.expenses, me);
  const signed = (n: number, currency: string) =>
    n > 0 ? `you lent ${money(n, currency)}` : n < 0 ? `you owe ${money(-n, currency)}` : null;

  return (
    <div className="flex flex-col gap-8">
      {/* Wide screens: the slip and the balances sit side by side instead of leaving a gap. */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <BalanceSlip
          label={`Your balance in ${group.name}`}
          lead={myBalance > 0 ? "You're owed" : myBalance < 0 ? "You owe" : "You're settled up"}
          amount={myBalance === 0 ? undefined : money(Math.abs(myBalance), balances.currency)}
          tone={myBalance > 0 ? "credit" : myBalance < 0 ? "debit" : "settled"}
          note={
            <>
              {money(spentCents, group.currency)} spent across {list.expenses.length}{" "}
              {list.expenses.length === 1 ? "bill" : "bills"}
              {months.length > 1
                ? `, ${months[months.length - 1]!.label} to ${months[0]!.label}`
                : ""}
              .
            </>
          }
          actions={
            myBalance < 0 ? (
              <>
                <Link href="#settle-up">
                  <Button size="lg">Settle up</Button>
                </Link>
                <Link href={`/groups/${group.id}/expenses/new`}>
                  <Button size="lg" variant="secondary">
                    <Plus className="size-4" aria-hidden /> Add expense
                  </Button>
                </Link>
                <Link href="#receipts">
                  <Button size="lg" variant="secondary">
                    <ScanLine className="size-4" aria-hidden /> Scan receipt
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Link href={`/groups/${group.id}/expenses/new`}>
                  <Button size="lg">
                    <Plus className="size-4" aria-hidden /> Add expense
                  </Button>
                </Link>
                <Link href="#receipts">
                  <Button size="lg" variant="secondary">
                    <ScanLine className="size-4" aria-hidden /> Scan receipt
                  </Button>
                </Link>
              </>
            )
          }
        />

        <BalancesPanel group={group} balances={balances} />
      </div>

      <section className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-8">
          {/* Scanning a receipt is the main way in, so it sits above the list. */}
          <ReceiptsPanel
            group={group}
            initialReceipts={receiptList.receipts}
            uploadsEnabled={meta.features.receiptUploads}
            samplesEnabled={meta.features.receiptSamples}
            scansPerDay={meta.limits.receiptScansPerDay}
          />

          <section aria-labelledby="expenses-heading" className="flex flex-col gap-4">
            <h2 id="expenses-heading" className="text-lg font-semibold">
              Expenses
            </h2>

            {list.expenses.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-surface py-12 text-center text-sm text-slate">
                <Receipt className="size-8" aria-hidden />
                No expenses yet. Add the first one.
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {months.map((m) => (
                  <section key={m.month} aria-label={m.label} className="flex flex-col gap-2">
                    {/* Sticks under the 56px top bar while its month scrolls past. */}
                    <div className="sticky top-14 z-10 -mx-1 flex items-baseline justify-between gap-3 bg-paper/90 px-2 py-2 text-sm backdrop-blur-md">
                      <h3 className="font-semibold">{m.label}</h3>
                      <p className="text-slate">
                        {money(m.totalCents, group.currency)} total
                        {m.myNetCents !== 0 ? (
                          <>
                            {", "}
                            <span className={m.myNetCents > 0 ? "text-credit" : "text-debit"}>
                              {signed(m.myNetCents, group.currency)}
                            </span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                      {m.expenses.map((e) => {
                        const net = myNet(e, me);
                        const payer = memberAvatar(group.participants, e.payerId);
                        return (
                          <li key={e.id}>
                            <Link
                              href={`/groups/${group.id}/expenses/${e.id}`}
                              className="grid grid-cols-[3rem_auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt active:scale-[.99] motion-safe:transition-[background-color,transform] motion-safe:duration-(--d1)"
                            >
                              <span className="text-xs leading-tight text-slate">
                                {new Date(`${e.spentOn}T00:00:00Z`).toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                  timeZone: "UTC",
                                })}
                              </span>
                              <span className="relative">
                                <ExpenseIcon description={e.description} category={e.category} />
                                {payer ? (
                                  // A solid disc under the see-through soft tone, so the tile doesn't show through.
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
                              <span className="min-w-0">
                                <span className="flex items-center gap-1.5 text-sm font-medium">
                                  <span className="truncate">{e.description}</span>
                                  {threads?.threads[e.id]?.commentCount ? (
                                    <span
                                      className="inline-flex shrink-0 items-center gap-0.5 text-xs font-normal text-slate"
                                      aria-label={`${threads.threads[e.id]!.commentCount} messages`}
                                    >
                                      <MessageCircle className="size-3.5" aria-hidden />
                                      {threads.threads[e.id]!.commentCount}
                                    </span>
                                  ) : null}
                                  {e.recurringId ? (
                                    <Repeat
                                      className="size-3.5 shrink-0 text-slate"
                                      aria-label="Posted by a recurring schedule"
                                    />
                                  ) : null}
                                </span>
                                {threads?.threads[e.id]?.openRequests.length ? (
                                  <span className="flex items-center gap-1 truncate text-xs text-debit">
                                    <UserMinus className="size-3.5 shrink-0" aria-hidden />
                                    {threads.threads[e.id]!.openRequests.map(name).join(", ")} asked
                                    to be left out
                                  </span>
                                ) : null}
                                <span className="block truncate text-xs text-slate">
                                  {name(e.payerId)} paid {money(e.totalCents, e.currency)}
                                  {e.original
                                    ? ` (${money(e.original.amountCents, e.original.currency)})`
                                    : ""}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "text-right text-sm",
                                  net > 0 && "text-credit",
                                  net < 0 && "text-debit",
                                  net === 0 && "text-xs text-slate",
                                )}
                              >
                                {signed(net, e.currency) ?? "not involved"}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </section>

          <RecurringPanel group={group} initial={recurring.recurring} />

          <PantryPanel group={group} initial={pantry.runs} />
        </div>

        <div className="flex flex-col gap-8">
          <MembersPanel group={group} />
          <HouseholdPanel group={group} initial={household} />
          <ActivityPanel group={group} initial={activity} />
        </div>
      </section>
    </div>
  );
}

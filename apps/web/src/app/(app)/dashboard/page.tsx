import { UserMinus, Users } from "lucide-react";
import Link from "next/link";
import {
  BalancesResponseSchema,
  GroupListResponseSchema,
  WaitingRequestsResponseSchema,
} from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
import { BalanceSlip, type SlipLine } from "@/components/ui/balance-slip";
import { GroupBadge } from "@/components/ui/group-badge";
import { money } from "@/lib/money";
import { buildOverview, waitingTitle, type GroupPosition } from "@/lib/overview";
import { serverApi } from "@/lib/server-api";
import { getServerSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { CreateGroupForm } from "./create-group-form";

export const metadata = { title: "Overview · BillSplit" };

function positionText(p: GroupPosition): string {
  if (!p.known) return "Balance unavailable";
  if (p.netCents > 0) return `You're owed ${money(p.netCents, p.currency)}`;
  if (p.netCents < 0) return `You owe ${money(-p.netCents, p.currency)}`;
  return "Settled up";
}

/** One group as a tile: its badge, its name, and what it means for you in words and colour. */
function GroupTile({ p }: { p: GroupPosition }) {
  return (
    <li>
      <Link
        href={`/groups/${p.id}`}
        aria-label={`${p.name}: ${positionText(p)}`}
        className="flex min-h-18 items-center gap-3 rounded-panel border border-line bg-surface px-4 py-3 hover:border-ink/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt active:scale-[.99] motion-safe:transition-[transform,border-color] motion-safe:duration-(--d1)"
      >
        <GroupBadge id={p.id} name={p.name} size="md" morph />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{p.name}</span>
          <span className="block text-[13px] text-slate">
            {p.memberCount} {p.memberCount === 1 ? "person" : "people"}, in {p.currency}
          </span>
        </span>
        <span
          className={cn(
            "shrink-0 text-right text-[15px] font-medium",
            p.netCents > 0 && "text-credit",
            p.netCents < 0 && "text-debit",
            p.netCents === 0 && "font-normal text-slate",
          )}
        >
          {positionText(p)}
        </span>
      </Link>
    </li>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string }>;
}) {
  const [{ verified }, session, list, waiting] = await Promise.all([
    searchParams,
    getServerSession(),
    serverApi("/groups", GroupListResponseSchema),
    serverApi("/me/waiting-requests", WaitingRequestsResponseSchema),
  ]);
  const requests = waiting?.requests ?? [];
  const user = session!.user;
  const groups = list?.groups ?? [];
  const balances = new Map(
    await Promise.all(
      groups.map(
        async (g) =>
          [g.id, await serverApi(`/groups/${g.id}/balances`, BalancesResponseSchema)] as const,
      ),
    ),
  );
  const { positions, totals, settledCount } = buildOverview(groups, balances);

  const lines: SlipLine[] = totals.flatMap((t) => [
    ...(t.owedToMeCents > 0
      ? [
          {
            key: `${t.currency}+`,
            lead: "You're owed",
            amount: money(t.owedToMeCents, t.currency),
            tone: "credit" as const,
          },
        ]
      : []),
    ...(t.iOweCents > 0
      ? [
          {
            key: `${t.currency}-`,
            lead: "You owe",
            amount: money(t.iOweCents, t.currency),
            tone: "debit" as const,
          },
        ]
      : []),
  ]);
  const first = user.name.split(" ")[0];
  const currencies = new Set(totals.map((t) => t.currency)).size;

  return (
    <div className="flex flex-col gap-10">
      {verified ? (
        <Alert tone="success">Email verified. Welcome aboard, {user.name.split(" ")[0]}.</Alert>
      ) : null}

      <h1 className="sr-only">Overview</h1>
      {/* Wide screens: the slip on the left, what needs doing on the right. */}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <BalanceSlip
          className="md:max-w-xl lg:max-w-none"
          label={
            groups.length === 0
              ? `Hi ${first}, welcome to BillSplit`
              : `Hi ${first}, across ${groups.length} ${groups.length === 1 ? "group" : "groups"}`
          }
          lead={groups.length === 0 ? "Nothing to split yet." : "You're all square."}
          lines={lines}
          note={
            groups.length === 0 ? (
              "Start a group for your flat or your next trip."
            ) : settledCount > 0 || currencies > 1 ? (
              <>
                {settledCount > 0
                  ? `${settledCount} ${settledCount === 1 ? "group is" : "groups are"} already settled up.`
                  : null}
                {settledCount > 0 && currencies > 1 ? " " : null}
                {currencies > 1 ? "Amounts in different currencies are kept apart." : null}
              </>
            ) : undefined
          }
          actions={
            <div id="new-group" className="w-full scroll-mt-20">
              <CreateGroupForm />
            </div>
          }
        />

        <div className="flex flex-col gap-8">
          {requests.length > 0 ? (
            <section
              aria-labelledby="waiting-heading"
              className="flex flex-col gap-2 rounded-panel border border-cobalt/25 bg-cobalt/6 p-2"
            >
              <h2 id="waiting-heading" className="px-2 pt-1 text-[15px] font-semibold">
                {waitingTitle(requests.length)}
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-row bg-surface">
                {requests.map((w) => (
                  <li key={w.id}>
                    <Link
                      href={`/groups/${w.groupId}/expenses/${w.expenseId}`}
                      className="flex min-h-11 items-center gap-3 px-4 py-3 text-sm hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt"
                    >
                      <UserMinus className="size-4 shrink-0 text-cobalt" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{w.requesterName}</span> asked to be left out
                        of <span className="font-medium">{w.description}</span>
                        <span className="block text-xs text-slate">In {w.groupName}</span>
                      </span>
                      <span className="shrink-0 font-medium text-cobalt">Answer</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {groups.length === 0 ? (
            <section className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-line bg-surface px-6 py-14 text-center">
              <Users className="size-8 text-slate" aria-hidden />
              <h2 className="text-lg font-semibold">No groups yet</h2>
              <p className="max-w-sm text-sm text-slate">
                Create one for your flat or your next trip, or open an invite link someone sent you.
              </p>
            </section>
          ) : (
            <section aria-labelledby="groups-heading" className="flex flex-col gap-3">
              <div className="flex items-end justify-between gap-4">
                <h2 id="groups-heading" className="text-lg font-semibold">
                  Groups
                </h2>
                <p className="text-[13px] text-slate">Most urgent first</p>
              </div>
              <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-1">
                {positions.map((p) => (
                  <GroupTile key={p.id} p={p} />
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

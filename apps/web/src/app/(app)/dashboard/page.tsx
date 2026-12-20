import { UserMinus, Users } from "lucide-react";
import Link from "next/link";
import {
  BalancesResponseSchema,
  GroupListResponseSchema,
  WaitingRequestsResponseSchema,
} from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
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

/** One group: its name, and what it means for you in words and colour. */
function GroupRow({ p }: { p: GroupPosition }) {
  return (
    <li>
      <Link
        href={`/groups/${p.id}`}
        aria-label={`${p.name}: ${positionText(p)}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 px-4 py-4 transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium">{p.name}</span>
          <span className="block text-xs text-slate">
            {p.memberCount} {p.memberCount === 1 ? "person" : "people"}, in {p.currency}
          </span>
        </span>

        <span
          className={cn(
            "text-right text-sm font-medium",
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

  const lines = totals.flatMap((t) => [
    ...(t.owedToMeCents > 0
      ? [
          {
            key: `${t.currency}+`,
            tone: "credit",
            text: `You're owed ${money(t.owedToMeCents, t.currency)}`,
          },
        ]
      : []),
    ...(t.iOweCents > 0
      ? [
          {
            key: `${t.currency}-`,
            tone: "debit",
            text: `You owe ${money(t.iOweCents, t.currency)}`,
          },
        ]
      : []),
  ]);

  return (
    <div className="flex flex-col gap-10">
      {verified ? (
        <Alert tone="success">Email verified. Welcome aboard, {user.name.split(" ")[0]}.</Alert>
      ) : null}

      <section className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-3">
          <h1 className="text-sm text-slate">
            Hi {user.name.split(" ")[0]}, here is where you stand
          </h1>
          {groups.length === 0 ? null : lines.length === 0 ? (
            <p className="text-4xl font-semibold tracking-tight sm:text-5xl">
              You&apos;re all square.
            </p>
          ) : (
            <p className="flex flex-col gap-1 text-4xl font-semibold tracking-tight sm:text-5xl">
              {lines.map((l) => (
                <span key={l.key} className={l.tone === "credit" ? "text-credit" : "text-debit"}>
                  {l.text}
                </span>
              ))}
            </p>
          )}
          {groups.length > 0 ? (
            <p className="text-sm text-slate">
              Across {groups.length} {groups.length === 1 ? "group" : "groups"}
              {settledCount > 0 ? `, ${settledCount} already settled up` : ""}. Amounts in different
              currencies are kept apart.
            </p>
          ) : null}
        </div>
        <div id="new-group" className="scroll-mt-20">
          <CreateGroupForm />
        </div>
      </section>

      {requests.length > 0 ? (
        <section aria-labelledby="waiting-heading" className="flex flex-col gap-3">
          <h2 id="waiting-heading" className="text-lg font-semibold">
            {waitingTitle(requests.length)}
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {requests.map((w) => (
              <li key={w.id}>
                <Link
                  href={`/groups/${w.groupId}/expenses/${w.expenseId}`}
                  className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-paper"
                >
                  <UserMinus className="size-4 shrink-0 text-debit" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{w.requesterName}</span> asked to be left out of{" "}
                    <span className="font-medium">{w.description}</span>
                    <span className="block text-xs text-slate">In {w.groupName}</span>
                  </span>
                  <span className="shrink-0 text-cobalt">Answer</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {groups.length === 0 ? (
        <section className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-surface px-6 py-14 text-center">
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
            <p className="text-xs text-slate">Most urgent first</p>
          </div>
          <div className="overflow-hidden rounded-lg border border-line bg-surface">
            <ul className="divide-y divide-line">
              {positions.map((p) => (
                <GroupRow key={p.id} p={p} />
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}

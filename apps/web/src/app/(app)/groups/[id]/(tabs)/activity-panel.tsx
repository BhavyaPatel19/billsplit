"use client";

import { Activity as ActivityIcon } from "lucide-react";
import { useState } from "react";
import {
  ActivityListResponseSchema,
  type Activity,
  type ActivityListResponse,
  type GroupDetail,
} from "@billsplit/contracts";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ExpenseIcon } from "@/components/ui/expense-icon";
import { api, ApiClientError } from "@/lib/api-client";
import { describeActivity, timeAgo } from "@/lib/activity-text";
import { memberAvatar } from "@/lib/identity";
import { cn } from "@/lib/utils";

export function ActivityPanel({
  group,
  initial,
}: {
  group: GroupDetail;
  initial: ActivityListResponse;
}) {
  const [items, setItems] = useState<Activity[]>(initial.activities);
  const [next, setNext] = useState(initial.next);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = new Map(group.participants.map((p) => [p.id, p.isMe ? "You" : p.displayName]));
  const name = (id: string) => names.get(id) ?? "Former member";

  const loadOlder = async () => {
    if (!next) return;
    setLoading(true);
    setError(null);
    try {
      const page = await api(
        `/groups/${group.id}/activity?cursor=${encodeURIComponent(next)}`,
        ActivityListResponseSchema,
      );
      setItems((prev) => [...prev, ...page.activities]);
      setNext(page.next);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load more");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Activity</h2>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line py-8 text-center text-sm text-slate">
          Nothing has happened here yet.
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface dark:bg-ink">
          {items.map((a) => {
            const actor = a.actorId ? memberAvatar(group.participants, a.actorId) : null;
            return (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <span className="relative shrink-0">
                  {a.kind === "expense.added" ||
                  a.kind === "expense.edited" ||
                  a.kind === "expense.deleted" ? (
                    <ExpenseIcon description={a.data.description} />
                  ) : (
                    <span className="inline-flex size-8 items-center justify-center">
                      <ActivityIcon
                        className={cn("size-4", a.involvesMe ? "text-cobalt" : "text-slate")}
                        aria-hidden
                      />
                    </span>
                  )}
                  {actor ? (
                    // Who did it, on a solid disc so the icon tile doesn't show through.
                    <span className="absolute -bottom-1.5 -right-1.5 rounded-full bg-surface ring-2 ring-surface dark:bg-ink dark:ring-ink">
                      <Avatar name={actor.name} tone={actor.tone} size="xs" className="flex" />
                    </span>
                  ) : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", a.involvesMe && "font-medium")}>
                    {describeActivity(a, name)}
                  </p>
                  <p className="text-xs text-slate">
                    <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString()}>
                      {timeAgo(a.createdAt)}
                    </time>
                    {a.involvesMe ? ", involves you" : ""}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {error ? <p className="text-sm text-debit">{error}</p> : null}
      {next ? (
        <Button variant="secondary" loading={loading} onClick={() => void loadOlder()}>
          Show older
        </Button>
      ) : null}
    </div>
  );
}

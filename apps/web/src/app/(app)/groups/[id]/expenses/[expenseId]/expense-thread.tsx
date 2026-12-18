"use client";

import { CommentSchema, type Comment, type CommentThread } from "@billsplit/contracts";
import { z } from "zod";
import { MessageCircle, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/activity-text";
import { api, ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const STATUS_TEXT = {
  open: "Waiting for an answer",
  approved: "Taken off the bill",
  declined: "Kept on the bill",
} as const;

/**
 * The conversation under an expense: comments, "leave me out" requests and their answers.
 * Posts refresh the page, so balances and the receipt update with the thread.
 */
export function ExpenseThread({
  groupId,
  expenseId,
  thread,
  names,
  me,
  onTheBill,
}: {
  groupId: string;
  expenseId: string;
  thread: CommentThread;
  /** Participant id → display name ("You" for the caller). */
  names: Record<string, string>;
  me: string;
  /** The caller has a share, so may ask to be left out. */
  onTheBill: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const base = `/groups/${groupId}/expenses/${expenseId}`;
  const name = (id: string | null) => (id ? (names[id] ?? "Former member") : "Former member");
  const myOpen = thread.comments.find(
    (c) => c.kind === "exclusion_request" && c.status === "open" && c.authorId === me,
  );

  async function run(key: string, call: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await call();
      after?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const post = () =>
    run(
      "comment",
      () => api(`${base}/comments`, CommentSchema, { body: { body: text } }),
      () => setText(""),
    );
  const ask = () =>
    run(
      "ask",
      () =>
        api(`${base}/exclusion-requests`, CommentSchema, {
          body: text.trim() ? { note: text.trim() } : {},
        }),
      () => {
        setText("");
        setAsking(false);
      },
    );
  const withdraw = (c: Comment) =>
    run(`withdraw-${c.id}`, () =>
      api(`${base}/exclusion-requests/${c.id}`, z.undefined(), { method: "DELETE" }),
    );
  const answer = (c: Comment, verb: "approve" | "decline") =>
    run(`${verb}-${c.id}`, () =>
      api(`${base}/exclusion-requests/${c.id}/${verb}`, CommentSchema, { body: {} }),
    );

  return (
    <section aria-labelledby="thread-title" className="flex flex-col gap-4">
      <h2 id="thread-title" className="flex items-center gap-2 font-semibold">
        <MessageCircle className="size-4 text-slate" aria-hidden />
        Talk about this bill
      </h2>

      {thread.comments.length === 0 ? (
        <p className="text-sm text-slate">
          No messages yet. Ask a question, or ask to be left out if this one wasn&apos;t yours.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {thread.comments.map((c) => {
            const request = c.kind === "exclusion_request";
            return (
              <li
                key={c.id}
                className={cn(
                  "flex flex-col gap-1 rounded-lg px-4 py-3 text-sm",
                  request ? "border border-line bg-surface" : "bg-paper",
                  c.authorId === me && !request && "bg-cobalt/8",
                )}
              >
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{name(c.authorId)}</span>
                  <time dateTime={c.createdAt} className="text-xs text-slate">
                    {timeAgo(c.createdAt)}
                  </time>
                </p>
                {request ? (
                  <p className="flex items-center gap-1.5 font-medium">
                    <UserMinus className="size-4 text-debit" aria-hidden />
                    {c.authorId === me ? "You asked" : `${name(c.authorId)} asked`} to be left out
                  </p>
                ) : null}
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
                {request && c.status ? (
                  <p
                    className={cn(
                      "text-xs",
                      c.status === "approved" && "text-credit",
                      c.status === "declined" && "text-slate",
                      c.status === "open" && "text-cobalt",
                    )}
                  >
                    {STATUS_TEXT[c.status]}
                    {c.resolvedById ? ` by ${name(c.resolvedById)}` : ""}
                  </p>
                ) : null}
                {request && c.status === "open" && c.authorId === me && !thread.canResolve ? (
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === `withdraw-${c.id}`}
                      disabled={busy !== null}
                      onClick={() => withdraw(c)}
                    >
                      Never mind, keep me on
                    </Button>
                  </div>
                ) : null}
                {request && c.status === "open" && thread.canResolve ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      loading={busy === `approve-${c.id}`}
                      disabled={busy !== null}
                      onClick={() => answer(c, "approve")}
                    >
                      Take {c.authorId === me ? "me" : name(c.authorId)} off
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy === `decline-${c.id}`}
                      disabled={busy !== null}
                      onClick={() => answer(c, "decline")}
                    >
                      Keep {c.authorId === me ? "me" : "them"} on
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (asking) void ask();
          else if (text.trim()) void post();
        }}
      >
        <label htmlFor="thread-text" className="sr-only">
          {asking ? "Why should you be left out? (optional)" : "Write a message"}
        </label>
        <textarea
          id="thread-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder={
            asking ? "Why? For example, I didn't use any of it (optional)" : "Write a message"
          }
          className="min-h-16 rounded-md border border-line bg-surface px-3 py-2 text-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25"
        />
        <div className="flex flex-wrap items-center gap-2">
          {asking ? (
            <>
              <Button type="submit" variant="danger" size="sm" loading={busy === "ask"}>
                Ask to be left out
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                type="submit"
                size="sm"
                loading={busy === "comment"}
                disabled={!text.trim() || busy !== null}
              >
                Send
              </Button>
              {onTheBill && !myOpen ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(true)}>
                  <UserMinus className="size-4" aria-hidden /> Ask to be left out
                </Button>
              ) : null}
            </>
          )}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-debit">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}

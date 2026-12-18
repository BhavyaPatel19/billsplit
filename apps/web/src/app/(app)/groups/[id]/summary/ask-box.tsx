"use client";

import {
  ASSISTANT_QUESTION_MAX,
  AskResponseSchema,
  type AssistantExchange,
  type AssistantState,
} from "@billsplit/contracts";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/activity-text";
import { api, ApiClientError } from "@/lib/api-client";

const SUGGESTIONS = [
  "Have I got back what I spent?",
  "Who still owes me, and how much?",
  "How much did we spend on food?",
  "What did I pay for?",
];

/** Ask the group assistant about this group. Numbers come from the server, not the model. */
export function AskBox({ groupId, initial }: { groupId: string; initial: AssistantState }) {
  const [text, setText] = useState("");
  const [history, setHistory] = useState<AssistantExchange[]>(initial.history);
  const [remaining, setRemaining] = useState(initial.remainingToday);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || pending) return;
    setPending(q);
    setError(null);
    try {
      const res = await api(`/groups/${groupId}/assistant`, AskResponseSchema, {
        body: { question: q },
      });
      setHistory((h) => [res.exchange, ...h]);
      setRemaining(res.remainingToday);
      setText("");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not ask right now. Try again.");
      if (err instanceof ApiClientError && err.status === 429) setRemaining(0);
    } finally {
      setPending(null);
    }
  };

  const out = remaining <= 0;

  return (
    <section id="ask" aria-labelledby="ask-title" className="flex scroll-mt-24 flex-col gap-4">
      <div>
        <h2 id="ask-title" className="inline-flex items-center gap-2 text-xl font-semibold">
          <Sparkles className="size-5 text-cobalt" aria-hidden /> Ask about this group
        </h2>
        <p className="text-sm text-slate">
          Ask in your own words. Answers use this group&rsquo;s own numbers.
        </p>
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <label htmlFor="ask-text" className="sr-only">
          Your question
        </label>
        <div className="flex gap-2">
          <input
            id="ask-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={ASSISTANT_QUESTION_MAX}
            disabled={out}
            placeholder="How much did I spend on gas?"
            className="h-10 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 text-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25 disabled:opacity-60"
          />
          <Button type="submit" loading={pending !== null} disabled={!text.trim() || out}>
            Ask
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={pending !== null || out}
              onClick={() => {
                setText(s);
                void ask(s);
              }}
              className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3 text-sm text-ink transition-colors hover:border-ink/40 disabled:opacity-60"
            >
              {s}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate" aria-live="polite">
          {out
            ? "That's all your questions for today. You can ask again tomorrow."
            : `${remaining} of ${initial.limit} questions left today`}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-debit">
            {error}
          </p>
        ) : null}
      </form>

      {pending || history.length > 0 ? (
        <ol className="flex flex-col gap-4" aria-live="polite">
          {pending ? (
            <li className="flex flex-col gap-1">
              <p className="text-sm text-slate">{pending}</p>
              <p className="animate-pulse text-slate motion-reduce:animate-none">Thinking…</p>
            </li>
          ) : null}
          {history.map((h) => (
            <li key={h.id} className="flex flex-col gap-1 border-l-2 border-line pl-3">
              <p className="text-sm text-slate">
                {h.question} <span className="text-xs">{timeAgo(h.createdAt)}</span>
              </p>
              <p className="whitespace-pre-line leading-relaxed">{h.answer}</p>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

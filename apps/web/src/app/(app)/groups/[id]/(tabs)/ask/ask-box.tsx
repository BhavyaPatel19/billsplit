"use client";

import {
  ASSISTANT_QUESTION_MAX,
  AskResponseSchema,
  type AssistantExchange,
  type AssistantState,
} from "@billsplit/contracts";
import { ArrowUp, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { timeAgo } from "@/lib/activity-text";
import { api, ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Have I got back what I spent?",
  "Who still owes me, and how much?",
  "How much did we spend on food?",
  "What did I pay for?",
];

/** The assistant's small round mark next to each answer. */
function AssistantMark() {
  return (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-cobalt/12 text-cobalt"
    >
      <Sparkles className="size-3.5" />
    </span>
  );
}

/**
 * Ask the group assistant about this group, as a chat: your questions on the right, answers on
 * the left, the composer docked at the bottom. Numbers come from the server, not the model.
 */
export function AskBox({ groupId, initial }: { groupId: string; initial: AssistantState }) {
  const [text, setText] = useState("");
  // The API sends newest first; the chat reads top to bottom, oldest first.
  const [history, setHistory] = useState<AssistantExchange[]>(() => [...initial.history].reverse());
  const [fresh, setFresh] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(initial.remainingToday);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // "/" or Cmd/Ctrl+K jumps to the composer, unless you are already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Keep the newest exchange (or the pending question) in view.
  useEffect(() => {
    if (pending || fresh) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [pending, fresh]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || pending) return;
    setPending(q);
    setError(null);
    try {
      const res = await api(`/groups/${groupId}/assistant`, AskResponseSchema, {
        body: { question: q },
      });
      setHistory((h) => [...h, res.exchange]);
      setFresh(res.exchange.id);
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
  const empty = history.length === 0 && !pending;

  return (
    // The min height lets the composer sit at the bottom of the screen even with a short chat:
    // the viewport minus the top bar, group header, tabs and the page's bottom padding.
    <section
      aria-label="Ask about this group"
      className="flex min-h-[calc(100svh-23rem)] flex-col gap-6 sm:min-h-[calc(100svh-21rem)]"
    >
      {empty ? (
        <div className="flex flex-col items-start gap-3 pt-2">
          <AssistantMark />
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.02em]">
              Ask anything about this group
            </h2>
            <p className="mt-1 max-w-prose text-[15px] text-slate">
              Who owes what, what you spent on food, whether you got your money back. Ask in your
              own words; every number comes from this group&rsquo;s own records.
            </p>
          </div>
        </div>
      ) : (
        <ol className="flex flex-col gap-5" aria-live="polite">
          {history.map((h) => (
            <li
              key={h.id}
              className={cn(
                "flex flex-col gap-3",
                h.id === fresh && "motion-safe:animate-[fade-in_var(--d2)_ease-out]",
              )}
            >
              <div className="flex flex-col items-end gap-1">
                <p className="max-w-[85%] rounded-panel rounded-br-md bg-cobalt/10 px-4 py-2.5 text-[15px] sm:max-w-[70%]">
                  {h.question}
                </p>
                <span className="pr-1 text-[13px] text-slate">{timeAgo(h.createdAt)}</span>
              </div>
              <div className="flex gap-3">
                <AssistantMark />
                <p className="min-w-0 flex-1 whitespace-pre-line pt-0.5 text-[15px] leading-relaxed">
                  {h.answer}
                </p>
              </div>
            </li>
          ))}
          {pending ? (
            <li className="flex flex-col gap-3">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-panel rounded-br-md bg-cobalt/10 px-4 py-2.5 text-[15px] sm:max-w-[70%]">
                  {pending}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <AssistantMark />
                <p className="shimmer-text text-[15px] text-slate">Thinking…</p>
              </div>
            </li>
          ) : null}
        </ol>
      )}
      <div ref={end} aria-hidden />

      {/* Docked above the phone's bottom tab bar (4rem + home bar), at the very bottom on wider screens. */}
      <form
        className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-paper/90 px-4 pb-3 pt-3 backdrop-blur-xl mt-auto sm:bottom-4 sm:mx-0 sm:rounded-panel sm:border sm:bg-surface/90 sm:px-4 sm:shadow-1"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        {empty ? (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={pending !== null || out}
                onClick={() => {
                  setText(s);
                  void ask(s);
                }}
                className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-sm text-ink hover:border-ink/40 focus-visible:outline-2 focus-visible:outline-cobalt disabled:opacity-60 motion-safe:transition-colors motion-safe:duration-(--d2)"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        <label htmlFor="ask-text" className="sr-only">
          Your question
        </label>
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-4 pr-1 focus-within:border-cobalt focus-within:ring-4 focus-within:ring-cobalt/15">
          <input
            ref={input}
            id="ask-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={ASSISTANT_QUESTION_MAX}
            disabled={out}
            autoComplete="off"
            placeholder="Ask about this group"
            className="h-11 min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-slate/80 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            aria-label="Ask"
            disabled={!text.trim() || out || pending !== null}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-cobalt text-white dark:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt disabled:opacity-40 motion-safe:transition-[transform,opacity] motion-safe:duration-(--d1) active:scale-95"
          >
            <ArrowUp className="size-5" aria-hidden strokeWidth={2.4} />
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 px-1 text-[13px] text-slate">
          <p aria-live="polite">
            {out
              ? "That's all your questions for today. You can ask again tomorrow."
              : `${remaining} of ${initial.limit} questions left today`}
          </p>
          <p className="hidden sm:block">
            Press <kbd className="rounded border border-line px-1">/</kbd> to ask
          </p>
        </div>
        {error ? (
          <p role="alert" className="px-1 text-sm text-debit">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}

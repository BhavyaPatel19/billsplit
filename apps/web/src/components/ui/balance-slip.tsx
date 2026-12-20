import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tone = "credit" | "debit" | "settled";

/** One printed line: the words, then the amount underneath. */
export type SlipLine = { key: string; lead: string; amount: string; tone: Tone };

const toneText = (tone: Tone) =>
  tone === "credit" ? "text-credit" : tone === "debit" ? "text-debit" : undefined;

/**
 * Your balance, printed on a receipt slip: the one bold moment on the page. The slip prints down
 * once when the page opens and the amount's characters rise in one after another. Both are
 * skipped for people who ask for reduced motion.
 */
const AMOUNT = "text-[44px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[56px]";

export function BalanceSlip({
  label,
  lead = "",
  amount,
  tone = "settled",
  lines,
  note,
  actions,
  className,
}: {
  /** The small line at the top, e.g. "Your balance in lorenzo 4106". */
  label: string;
  /** The words before the amount: "You owe", "You're owed", or the whole line when settled. */
  lead?: string;
  amount?: string | undefined;
  tone?: Tone;
  /** Several amounts on one slip (the dashboard: owed and owe). Replaces lead/amount/tone. */
  lines?: readonly SlipLine[] | undefined;
  note?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label="Your balance" className={cn("slip-shadow", className)}>
      <div className="receipt bg-surface px-6 pb-7 pt-6 motion-safe:animate-[slip-print_var(--d3)_var(--ease-snap)_both] dark:bg-raised sm:px-8">
        <p className="text-[13px] text-slate">{label}</p>
        <div aria-hidden className="mt-3 border-t border-dashed border-line" />
        {lines && lines.length > 0 ? (
          <div className="mt-4 flex flex-col gap-3">
            {lines.map((l, i) => (
              <div key={l.key}>
                <p className={cn("text-[17px] font-medium", toneText(l.tone))}>{l.lead}</p>
                <p className={cn(AMOUNT, toneText(l.tone))}>
                  <RisingText key={l.amount} text={l.amount} delay={120 + i * 180} />
                </p>
              </div>
            ))}
          </div>
        ) : (
          <>
            <p className={cn("mt-4 text-[17px] font-medium", toneText(tone))}>
              {amount ? lead : null}
            </p>
            <p className={cn(AMOUNT, toneText(tone))}>
              <RisingText key={amount ?? lead} text={amount ?? lead} />
            </p>
          </>
        )}
        {note ? <div className="mt-2 text-[15px] text-slate">{note}</div> : null}
        {actions ? (
          <>
            <div aria-hidden className="mt-5 border-t border-dashed border-line" />
            <div className="mt-5 flex flex-wrap gap-2">{actions}</div>
          </>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Text whose characters rise in with a 30ms stagger. Each character is its own inline-block, so
 * nothing changes width while it moves. Screen readers get the plain text once.
 */
export function RisingText({ text, delay = 120 }: { text: string; delay?: number }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      {/* Words wrap as wholes; inside a word, each character rises on its own. */}
      <span aria-hidden>
        {text.split(" ").map((word, w, words) => {
          const start = words.slice(0, w).join(" ").length + (w > 0 ? 1 : 0);
          return (
            <span key={w}>
              {w > 0 ? " " : null}
              <span className="whitespace-nowrap">
                {[...word].map((ch, i) => (
                  <span
                    key={i}
                    className="inline-block motion-safe:animate-[rise_420ms_var(--ease-snap)_both]"
                    style={{ animationDelay: `${delay + (start + i) * 30}ms` }}
                  >
                    {ch}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
}

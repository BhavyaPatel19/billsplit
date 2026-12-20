import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tone = "credit" | "debit" | "settled";

/**
 * Your balance, printed on a receipt slip: the one bold moment on the page. The slip prints down
 * once when the page opens and the amount's characters rise in one after another. Both are
 * skipped for people who ask for reduced motion.
 */
export function BalanceSlip({
  label,
  lead,
  amount,
  tone,
  note,
  actions,
  className,
}: {
  /** The small line at the top, e.g. "Your balance in lorenzo 4106". */
  label: string;
  /** The words before the amount: "You owe", "You're owed", or the whole line when settled. */
  lead: string;
  amount?: string | undefined;
  tone: Tone;
  note?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label="Your balance" className={cn("slip-shadow", className)}>
      <div className="receipt bg-surface px-6 pb-7 pt-6 motion-safe:animate-[slip-print_var(--d3)_var(--ease-snap)_both] dark:bg-raised sm:px-8">
        <p className="text-[13px] text-slate">{label}</p>
        <div aria-hidden className="mt-3 border-t border-dashed border-line" />
        <p
          className={cn(
            "mt-4 text-[17px] font-medium",
            tone === "credit" && "text-credit",
            tone === "debit" && "text-debit",
          )}
        >
          {amount ? lead : null}
        </p>
        <p
          className={cn(
            "text-[44px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[56px]",
            tone === "credit" && "text-credit",
            tone === "debit" && "text-debit",
          )}
        >
          <RisingText key={amount ?? lead} text={amount ?? lead} />
        </p>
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
export function RisingText({ text }: { text: string }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="whitespace-nowrap">
        {[...text].map((ch, i) => (
          <span
            key={i}
            className="inline-block motion-safe:animate-[rise_420ms_var(--ease-snap)_both]"
            style={{ animationDelay: `${120 + i * 30}ms` }}
          >
            {ch === " " ? " " : ch}
          </span>
        ))}
      </span>
    </>
  );
}

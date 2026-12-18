import { cn } from "@/lib/utils";

export interface RibbonPart {
  key: string;
  label: string;
  value: number;
  /** Already-formatted value, shown in the legend. */
  text: string;
  bg: string;
  strong?: boolean;
}

/**
 * One bar for a whole, cut into its parts: a bill into each person's share, a month into its
 * categories. Every part is also listed with its amount, so the colours are never the only key.
 */
export function SplitRibbon({
  parts,
  label,
  className,
  size = "md",
}: {
  parts: RibbonPart[];
  label: string;
  className?: string;
  size?: "md" | "lg";
}) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div
        role="img"
        aria-label={label}
        className={cn(
          "flex w-full gap-0.5 overflow-hidden rounded-md",
          size === "lg" ? "h-5" : "h-3",
        )}
      >
        {shown.map((p) => (
          <span
            key={p.key}
            className={cn("h-full min-w-1", p.bg)}
            style={{ flexGrow: total > 0 ? p.value / total : 1, flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-sm", p.bg)} />
              <span className={cn("truncate", p.strong && "font-semibold")}>{p.label}</span>
            </span>
            <span className="shrink-0 text-slate">
              {p.text}
              {total > 0 && p.value > 0 ? (
                <span className="ml-1.5 text-xs">{Math.round((p.value / total) * 100)}%</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

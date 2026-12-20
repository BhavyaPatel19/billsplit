import { cn } from "@/lib/utils";

/** One grey block of a loading skeleton. Size it with className. */
export function Bone({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden className={cn("skeleton", className)} style={style} />;
}

/** The balance slip's outline while it loads: same size, so nothing jumps when it arrives. */
export function SlipSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("slip-shadow", className)}>
      <div className="receipt flex flex-col gap-4 bg-surface px-6 pb-7 pt-6 dark:bg-raised sm:px-8">
        <Bone className="h-3.5 w-40" />
        <div className="border-t border-dashed border-line" />
        <Bone className="h-4 w-24" />
        <Bone className="h-12 w-52 sm:h-14" />
        <Bone className="h-4 w-64 max-w-full" />
        <div className="border-t border-dashed border-line" />
        <Bone className="h-12 w-40 rounded-md" />
      </div>
    </div>
  );
}

/** A list of rows, as on the group page and the dashboard. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-panel border border-line bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-0"
        >
          <Bone className="size-9 rounded-row" />
          <div className="flex flex-1 flex-col gap-2">
            <Bone className="h-3.5 w-2/5" />
            <Bone className="h-3 w-1/4" />
          </div>
          <Bone className="h-3.5 w-16" />
        </div>
      ))}
    </div>
  );
}

/** Announces the wait once to screen readers; the bones themselves are hidden from them. */
export function LoadingNote({ children }: { children: string }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  );
}

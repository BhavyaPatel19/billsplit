import { ViewTransition } from "react";
import { initials, toneFor } from "@/lib/identity";
import { cn } from "@/lib/utils";

const SIZE = {
  sm: "size-9 rounded-[10px] text-[13px]",
  md: "size-11 rounded-xl text-[15px]",
  lg: "size-14 rounded-[14px] text-lg",
} as const;

/** A group's monogram on its own colour: the same colour for the group everywhere. */
export function GroupBadge({
  id,
  name,
  size = "md",
  morph = false,
  className,
}: {
  id: string;
  name: string;
  size?: keyof typeof SIZE;
  /**
   * Morph between pages: the dashboard tile's badge flies into the group header. Only one badge
   * per group may morph on a page (duplicate names cancel the transition).
   */
  morph?: boolean;
  className?: string;
}) {
  const badge = (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center font-semibold tracking-[-0.02em]",
        toneFor(id).solid,
        SIZE[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
  return morph ? <ViewTransition name={`group-${id}`}>{badge}</ViewTransition> : badge;
}

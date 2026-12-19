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
  className,
}: {
  id: string;
  name: string;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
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
}

import { initials, type Tone } from "@/lib/identity";
import { cn } from "@/lib/utils";

const SIZE = {
  xs: "size-5 text-[9px]",
  sm: "size-7 text-[11px]",
  md: "size-9 text-[13px]",
  lg: "size-12 text-base",
} as const;

/**
 * A person: their initials in a circle of their colour. The name is always written next to
 * it, so the circle is decoration for sighted readers and hidden from screen readers.
 */
export function Avatar({
  name,
  tone,
  size = "sm",
  className,
}: {
  name: string;
  tone: Tone;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none",
        tone.soft,
        SIZE[size],
        "before:content-[attr(data-initials)]",
        className,
      )}
      // Drawn by CSS, so the initials never join the row's text (the name is written beside it).
      data-initials={initials(name)}
    />
  );
}

/** Overlapping avatars, the first few people of a group, then "+3". */
export function AvatarStack({
  people,
  max = 4,
  size = "sm",
  className,
}: {
  people: readonly { name: string; tone: Tone }[];
  max?: number;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span aria-hidden className={cn("inline-flex items-center", className)}>
      {/* Soft tones are see-through: each sits on a solid disc so overlaps stay legible. */}
      {shown.map((p, i) => (
        <span
          key={`${p.name}-${i}`}
          className={cn("rounded-full bg-surface ring-2 ring-surface", i > 0 && "-ml-1")}
        >
          <Avatar name={p.name} tone={p.tone} size={size} className="flex" />
        </span>
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "-ml-2 inline-flex items-center justify-center rounded-full bg-line font-semibold text-slate ring-2 ring-surface",
            SIZE[size],
          )}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}

import type { ExpenseCategory } from "@billsplit/contracts";
import { iconFor } from "@/lib/expense-icon";
import { cn } from "@/lib/utils";

/** A light wash of the category colour behind the icon in full colour. Matches CATEGORY_BG. */
const TINT: Record<ExpenseCategory, string> = {
  groceries: "bg-s1/12 text-s1",
  rent: "bg-s4/12 text-s4",
  utilities: "bg-s3/12 text-s3",
  dining: "bg-s2/14 text-s2",
  transport: "bg-s5/12 text-s5",
  other: "bg-s6/12 text-s6",
};

const SIZE = {
  sm: { box: "size-8 rounded-md", icon: "size-4" },
  lg: { box: "size-12 rounded-lg", icon: "size-6" },
} as const;

/** The icon for an expense, picked from its name (see `iconFor`), in a tinted square. */
export function ExpenseIcon({
  description,
  category,
  size = "sm",
  className,
}: {
  description: string;
  category?: ExpenseCategory | null;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const { Icon, tone } = iconFor(description, category);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        SIZE[size].box,
        TINT[tone],
        className,
      )}
    >
      <Icon className={SIZE[size].icon} strokeWidth={1.75} />
    </span>
  );
}

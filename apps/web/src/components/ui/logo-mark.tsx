import { cn } from "@/lib/utils";

/** The BillSplit mark: the balance beam at its simplest, a debit half and a credit half. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-3.5 w-7 overflow-hidden rounded-[3px]", className)}>
      <span className="w-1/2 bg-debit" />
      <span className="w-1/2 bg-credit" />
    </span>
  );
}

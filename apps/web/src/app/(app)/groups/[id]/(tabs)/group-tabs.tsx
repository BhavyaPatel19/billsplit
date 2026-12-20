"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { GROUP_TABS, groupTabFromPath } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * The group's route tabs. One underline slides to the current tab; on phones the row scrolls
 * sideways and keeps the current tab in view.
 */
export function GroupTabs({ groupId }: { groupId: string }) {
  const pathname = usePathname();
  const current = groupTabFromPath(pathname);
  const row = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);

  // Positions the underline straight on the DOM node: no state, so no extra render.
  useLayoutEffect(() => {
    const place = () => {
      const active = row.current?.querySelector<HTMLElement>("[aria-current=page]");
      if (!bar.current) return;
      if (!active) {
        bar.current.style.opacity = "0";
        return;
      }
      bar.current.style.opacity = "1";
      bar.current.style.width = `${active.offsetWidth}px`;
      bar.current.style.transform = `translateX(${active.offsetLeft}px)`;
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [current]);

  return (
    <nav aria-label="Group sections" className="-mx-4 border-b border-line print:hidden sm:mx-0">
      <div
        ref={row}
        className="relative flex overflow-x-auto px-4 [scrollbar-width:none] sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {GROUP_TABS.map((t) => (
          <Link
            key={t.key}
            href={`/groups/${groupId}${t.path}`}
            aria-current={current === t.key ? "page" : undefined}
            className={cn(
              "flex min-h-11 shrink-0 items-center whitespace-nowrap px-3 text-[15px] font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt motion-safe:transition-colors motion-safe:duration-(--d2) first:pl-0 sm:first:pl-3",
              current === t.key ? "text-ink" : "text-slate hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
        <span
          ref={bar}
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-cobalt opacity-0 motion-safe:transition-[transform,width] motion-safe:duration-(--d2) motion-safe:ease-(--ease-snap)"
        />
      </div>
    </nav>
  );
}

"use client";

import { House, Plus, Settings, LogOut, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { GroupBadge } from "@/components/ui/group-badge";
import { authClient } from "@/lib/auth-client";
import { toneFor } from "@/lib/identity";
import { activeTab, addHref } from "@/lib/shell";
import { cn } from "@/lib/utils";

type ShellGroup = { id: string; name: string };
type ShellUser = { id: string; name: string; email: string };

/** Closes on Escape or a click outside `ref`, and hands focus back to `returnTo`. */
function useDismiss(
  open: boolean,
  close: () => void,
  ref: React.RefObject<HTMLElement | null>,
  returnTo?: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        returnTo?.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, close, ref, returnTo]);
}

/** The sticky top bar. It sits flat on the page and lifts (a hairline shadow) once you scroll. */
export function TopBar({ children }: { children: ReactNode }) {
  const [lifted, setLifted] = useState(false);
  useEffect(() => {
    const onScroll = () => setLifted(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={cn(
        "sticky top-0 z-30 border-b bg-surface/80 backdrop-blur-xl backdrop-saturate-150 motion-safe:transition-[box-shadow,border-color] motion-safe:duration-(--d2) print:hidden",
        lifted ? "border-line shadow-1" : "border-transparent",
      )}
    >
      {children}
    </header>
  );
}

/** Your avatar in the top bar; it opens a small menu with Settings and Sign out. */
export function UserMenu({ user }: { user: ShellUser }) {
  const pathname = usePathname();
  // The menu remembers the page it was opened on, so navigating away closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const [leaving, setLeaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const router = useRouter();
  const close = useCallback(() => setOpenOn(null), []);
  useDismiss(open, close, box, button);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${user.name}`}
        onClick={() => setOpenOn(open ? null : pathname)}
        className="flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-cobalt"
      >
        <Avatar
          name={user.name}
          tone={toneFor(user.id)}
          size="md"
          className="motion-safe:transition-transform motion-safe:duration-(--d1) active:scale-95"
        />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          className="absolute right-0 top-[calc(100%+6px)] w-64 origin-top-right rounded-panel border border-line bg-raised p-1.5 shadow-1 motion-safe:animate-[menu-in_var(--d2)_var(--ease-snap)]"
        >
          <div className="px-3 pb-2 pt-1.5">
            <p className="truncate text-[15px] font-semibold">{user.name}</p>
            <p className="truncate text-[13px] text-slate">{user.email}</p>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link
            role="menuitem"
            href="/settings"
            onClick={close}
            className="flex min-h-11 items-center gap-3 rounded-row px-3 text-[15px] hover:bg-line/60 focus-visible:bg-line/60 focus-visible:outline-none"
          >
            <Settings aria-hidden className="size-4 text-slate" />
            Settings
          </Link>
          <button
            role="menuitem"
            type="button"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true);
              await authClient.signOut();
              router.push("/login");
              router.refresh();
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-row px-3 text-left text-[15px] hover:bg-line/60 focus-visible:bg-line/60 focus-visible:outline-none disabled:opacity-60"
          >
            <LogOut aria-hidden className="size-4 text-slate" />
            {leaving ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Phones only: Home, a centre "+ Add", and You, pinned to the bottom above the home bar. */
export function BottomTabs({ groups }: { groups: ShellGroup[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const tab = activeTab(pathname);
  const [pickingOn, setPickingOn] = useState<string | null>(null);
  const picking = pickingOn === pathname;
  const stopPicking = useCallback(() => setPickingOn(null), []);
  const target = addHref(
    pathname,
    groups.map((g) => g.id),
  );

  const item =
    "flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium focus-visible:outline-2 focus-visible:outline-cobalt motion-safe:transition-colors motion-safe:duration-(--d2)";

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 sm:hidden print:hidden"
      >
        <div className="mx-auto flex h-16 max-w-md items-center px-6">
          <Link
            href="/dashboard"
            aria-current={tab === "home" ? "page" : undefined}
            className={cn(item, tab === "home" ? "text-ink" : "text-slate")}
          >
            <House aria-hidden className="size-[22px]" strokeWidth={tab === "home" ? 2.3 : 1.8} />
            Home
          </Link>
          <div className="flex flex-1 justify-center">
            <button
              type="button"
              aria-label="Add an expense"
              aria-haspopup={target ? undefined : "dialog"}
              onClick={() => (target ? router.push(target) : setPickingOn(pathname))}
              className="flex size-13 -translate-y-1.5 items-center justify-center rounded-full bg-cobalt text-white dark:text-paper shadow-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt motion-safe:transition-transform motion-safe:duration-(--d1) active:scale-92"
            >
              <Plus aria-hidden className="size-6" strokeWidth={2.4} />
            </button>
          </div>
          <Link
            href="/settings"
            aria-current={tab === "you" ? "page" : undefined}
            className={cn(item, tab === "you" ? "text-ink" : "text-slate")}
          >
            <UserRound
              aria-hidden
              className="size-[22px]"
              strokeWidth={tab === "you" ? 2.3 : 1.8}
            />
            You
          </Link>
        </div>
      </nav>
      {picking ? <GroupPicker groups={groups} onClose={stopPicking} /> : null}
    </>
  );
}

/** A bottom sheet: which group does the new expense go in? */
function GroupPicker({ groups, onClose }: { groups: ShellGroup[]; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDismiss(true, onClose, sheet);
  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>("a,button")?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !sheet.current) return;
      const items = [...sheet.current.querySelectorAll<HTMLElement>("a,button")];
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => document.removeEventListener("keydown", trap);
  }, []);

  return (
    <div className="fixed inset-0 z-40 bg-ink/30 motion-safe:animate-[fade-in_var(--d2)_ease-out] sm:hidden">
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-slip bg-raised px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-slip motion-safe:animate-[sheet-up_var(--d3)_var(--ease-snap)]"
      >
        <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
        <div className="mb-2 flex items-center justify-between">
          <h2 id={titleId} className="text-[17px] font-semibold">
            Add an expense to…
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-11 items-center justify-center rounded-full text-slate hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-cobalt"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        {groups.length === 0 ? (
          <p className="pb-4 text-[15px] text-slate">
            You aren&apos;t in a group yet.{" "}
            <Link href="/dashboard#new-group" onClick={onClose} className="font-medium text-cobalt">
              Start one
            </Link>{" "}
            first.
          </p>
        ) : (
          <ul className="flex flex-col">
            {groups.map((g) => (
              <li key={g.id}>
                <Link
                  href={`/groups/${g.id}/expenses/new`}
                  onClick={onClose}
                  className="flex min-h-14 items-center gap-3 rounded-row px-2 text-[15px] font-medium hover:bg-line/60 focus-visible:bg-line/60 focus-visible:outline-none active:scale-[.99]"
                >
                  <GroupBadge id={g.id} name={g.name} size="sm" />
                  <span className="truncate">{g.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

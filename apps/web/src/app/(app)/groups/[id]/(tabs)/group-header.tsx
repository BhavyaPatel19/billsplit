"use client";

import { ArrowLeft, Coins, Ellipsis, Link2, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { GroupDetailSchema, InviteSchema, type GroupDetail } from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
import { AvatarStack } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { GroupBadge } from "@/components/ui/group-badge";
import { api, ApiClientError } from "@/lib/api-client";
import { currencyOptions } from "@/lib/fx";
import { toneAt } from "@/lib/identity";

type Panel = "invite" | "currency" | "delete" | null;

/**
 * The group's name, badge and members, a search button, and a ⋯ menu for the rarer actions
 * (invite, currency, delete). Each menu action opens a panel under the header.
 */
export function GroupHeader({ group }: { group: GroupDetail }) {
  const router = useRouter();
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<"invite" | "delete" | "currency" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Search and the menu remember the page they were opened on, so navigating closes them.
  const [searchOn, setSearchOn] = useState<string | null>(null);
  const [menuOn, setMenuOn] = useState<string | null>(null);
  const searching = searchOn === pathname;
  const menuOpen = menuOn === pathname;
  const owner = group.myRole === "owner";

  const createInvite = async () => {
    setPanel("invite");
    setBusy("invite");
    setError(null);
    try {
      const invite = await api(`/groups/${group.id}/invites`, InviteSchema, { body: {} });
      setInviteUrl(invite.url);
      setCopied(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not create an invite link");
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  /** Owner only, and only before any money is recorded (the API answers 409 after that). */
  const changeCurrency = async (currency: string) => {
    setBusy("currency");
    setError(null);
    try {
      await api(`/groups/${group.id}`, GroupDetailSchema, {
        method: "PATCH",
        body: { currency },
      });
      setPanel(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not change the currency");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    setError(null);
    try {
      await api(`/groups/${group.id}`, InviteSchema.optional(), { method: "DELETE" });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not delete the group");
      setBusy(null);
    }
  };

  const people = group.participants.map((p, i) => ({ name: p.displayName, tone: toneAt(i) }));
  const iconButton =
    "flex size-11 items-center justify-center rounded-full text-slate hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-cobalt motion-safe:transition-colors motion-safe:duration-(--d2)";

  return (
    <header className="flex flex-col gap-4 print:hidden">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1 self-start text-sm text-slate hover:text-ink pointer-coarse:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden /> All groups
      </Link>
      <div className="flex items-center gap-3 sm:gap-4">
        <GroupBadge id={group.id} name={group.name} size="lg" morph />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
            {group.name}
          </h1>
          <p className="mt-0.5 flex items-center gap-2 text-sm text-slate">
            <AvatarStack people={people} size="sm" max={4} className="hidden sm:inline-flex" />
            <span className="truncate">
              {group.memberCount} {group.memberCount === 1 ? "person" : "people"}, {group.currency}
            </span>
          </p>
        </div>
        <button
          type="button"
          aria-label="Search this group"
          aria-expanded={searching}
          onClick={() => setSearchOn(searching ? null : pathname)}
          className={iconButton}
        >
          <Search className="size-5" aria-hidden />
        </button>
        <OverflowMenu open={menuOpen} setOpen={(o) => setMenuOn(o ? pathname : null)}>
          <MenuItem onSelect={() => void createInvite()}>
            <Link2 className="size-4 text-slate" aria-hidden /> Invite link
          </MenuItem>
          {owner ? (
            <MenuItem onSelect={() => setPanel("currency")}>
              <Coins className="size-4 text-slate" aria-hidden /> Change currency
            </MenuItem>
          ) : null}
          {owner ? (
            <MenuItem onSelect={() => setPanel("delete")} danger>
              <Trash2 className="size-4" aria-hidden /> Delete group
            </MenuItem>
          ) : null}
        </OverflowMenu>
      </div>

      {searching ? (
        <form
          action={`/groups/${group.id}/search`}
          method="get"
          role="search"
          className="relative motion-safe:animate-[menu-in_var(--d2)_var(--ease-snap)]"
        >
          <label className="sr-only" htmlFor="group-search">
            Search expenses and receipts
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate"
            aria-hidden
          />
          <input
            id="group-search"
            type="search"
            name="q"
            maxLength={200}
            autoFocus
            placeholder="Search bills, items, stores"
            onKeyDown={(e) => e.key === "Escape" && setSearchOn(null)}
            className="h-12 w-full rounded-panel border border-line bg-surface pl-10 pr-4 text-[15px] focus:border-cobalt focus:outline-none focus:ring-4 focus:ring-cobalt/15"
          />
        </form>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}
      {panel === "invite" && inviteUrl ? (
        <Alert tone="success" title="Share this link (valid for 7 days)">
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-surface/60 px-2 py-1 text-xs dark:bg-black/30">
              {inviteUrl}
            </code>
            <Button size="sm" variant="secondary" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPanel(null)}>
              Done
            </Button>
          </div>
        </Alert>
      ) : null}
      {panel === "currency" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-panel border border-line bg-surface p-4">
          <label htmlFor="group-currency" className="text-sm font-medium">
            Group currency
          </label>
          <select
            id="group-currency"
            className="h-10 rounded-md border border-line bg-surface px-3 text-sm"
            value={group.currency}
            disabled={busy === "currency"}
            onChange={(e) => void changeCurrency(e.target.value)}
          >
            {currencyOptions(group.currency).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <p className="text-sm text-slate">Only before any money is recorded.</p>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPanel(null)}>
            Close
          </Button>
        </div>
      ) : null}
      {panel === "delete" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-panel border border-debit/30 bg-debit-soft p-4">
          <p className="text-sm">
            Delete {group.name} and its whole history for everyone? This can&rsquo;t be undone.
          </p>
          <div className="ml-auto flex gap-2">
            <Button variant="danger" size="sm" loading={busy === "delete"} onClick={remove}>
              Delete for everyone
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPanel(null)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : null}
    </header>
  );
}

function OverflowMenu({
  open,
  setOpen,
  children,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), [setOpen]);

  useEffect(() => {
    if (!open) return;
    const items = () => [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    items()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        list[(at + 1) % list.length]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        list[(at - 1 + list.length) % list.length]?.focus();
      } else if (e.key === "Tab") {
        close();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, close]);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
        className="flex size-11 items-center justify-center rounded-full text-slate hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-cobalt"
      >
        {open ? <X className="size-5" aria-hidden /> : <Ellipsis className="size-5" aria-hidden />}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Group options"
          onClick={close}
          className="absolute right-0 top-[calc(100%+6px)] z-20 w-56 origin-top-right rounded-panel border border-line bg-raised p-1.5 shadow-1 motion-safe:animate-[menu-in_var(--d2)_var(--ease-snap)]"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({
  onSelect,
  danger,
  children,
}: {
  onSelect: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      onClick={onSelect}
      className={
        "flex min-h-11 w-full items-center gap-3 rounded-row px-3 text-left text-[15px] hover:bg-line/60 focus-visible:bg-line/60 focus-visible:outline-none " +
        (danger ? "text-debit" : "")
      }
    >
      {children}
    </button>
  );
}

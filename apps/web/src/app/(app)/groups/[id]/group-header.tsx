"use client";

import {
  ArrowLeft,
  ChartColumn,
  FileText,
  Link2,
  NotebookText,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GroupDetailSchema, InviteSchema, type GroupDetail } from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api-client";
import { currencyOptions } from "@/lib/fx";

export function GroupHeader({ group }: { group: GroupDetail }) {
  const router = useRouter();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<"invite" | "delete" | "currency" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const createInvite = async () => {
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

  return (
    <header className="flex flex-col gap-4">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1 text-sm text-slate hover:underline dark:text-slate"
      >
        <ArrowLeft className="size-4" aria-hidden /> All groups
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.025em]">{group.name}</h1>
          <p className="text-sm text-slate">
            {group.memberCount} {group.memberCount === 1 ? "person" : "people"} ·{" "}
            {group.myRole === "owner" ? (
              <select
                aria-label="Group currency"
                className="rounded border border-transparent bg-transparent text-sm hover:border-line"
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
            ) : (
              group.currency
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form
            action={`/groups/${group.id}/search`}
            method="get"
            role="search"
            className="flex items-center"
          >
            <label className="sr-only" htmlFor="group-search">
              Search expenses and receipts
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate"
                aria-hidden
              />
              <input
                id="group-search"
                type="search"
                name="q"
                maxLength={200}
                placeholder="Search bills, items, stores"
                className="h-10 w-56 rounded-md border border-line bg-surface pl-8 pr-3 text-sm dark:bg-ink"
              />
            </div>
          </form>
          <Link href={`/groups/${group.id}/summary#ask`}>
            <Button variant="secondary">
              <Sparkles className="size-4 text-cobalt" aria-hidden /> Ask AI
            </Button>
          </Link>
          <Link href={`/groups/${group.id}/summary`}>
            <Button variant="ghost">
              <NotebookText className="size-4" aria-hidden /> Summary
            </Button>
          </Link>
          <Link href={`/groups/${group.id}/insights`}>
            <Button variant="ghost">
              <ChartColumn className="size-4" aria-hidden /> Insights
            </Button>
          </Link>
          <Link href={`/groups/${group.id}/report`}>
            <Button variant="ghost">
              <FileText className="size-4" aria-hidden /> Report
            </Button>
          </Link>
          <Button variant="secondary" loading={busy === "invite"} onClick={createInvite}>
            <Link2 className="size-4" aria-hidden /> Invite link
          </Button>
          {group.myRole === "owner" ? (
            confirmDelete ? (
              <>
                <Button variant="danger" loading={busy === "delete"} onClick={remove}>
                  Delete for everyone
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete group"
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            )
          ) : null}
        </div>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {inviteUrl ? (
        <Alert tone="success" title="Share this link (valid for 7 days)">
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-surface/60 px-2 py-1 text-xs dark:bg-black/30">
              {inviteUrl}
            </code>
            <Button size="sm" variant="secondary" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </Alert>
      ) : null}
    </header>
  );
}

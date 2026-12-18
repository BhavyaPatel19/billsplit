import Image from "next/image";
import Link from "next/link";
import { InvitePreviewSchema } from "@billsplit/contracts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { serverApiUrl } from "@/lib/api";
import { getServerSession } from "@/lib/session";
import { AcceptButton } from "./accept-button";
import { LogoMark } from "@/components/ui/logo-mark";

export const metadata = { title: "Join a group · BillSplit" };

const STATUS_COPY: Record<string, string> = {
  expired: "This invite has expired. Ask for a new link.",
  revoked: "This invite was revoked by the group owner.",
  exhausted: "This invite has already been used the maximum number of times.",
  claimed: "This personal invite has already been claimed.",
};

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [session, res] = await Promise.all([
    getServerSession(),
    fetch(`${serverApiUrl()}/api/invites/${encodeURIComponent(code)}`, { cache: "no-store" }),
  ]);
  const preview = res.ok ? InvitePreviewSchema.parse(await res.json()) : null;
  const returnTo = `/join/${encodeURIComponent(code)}`;

  const field = "flex flex-col gap-0.5";
  const term = "text-xs text-slate";
  const value = "truncate text-base font-semibold";

  return (
    <main className="relative isolate flex min-h-screen flex-col items-center justify-center gap-8 px-4 py-12">
      <Image
        src="/photos/road-trip-sunset.jpg"
        alt=""
        fill
        preload
        sizes="100vw"
        className="-z-10 object-cover"
      />
      <div aria-hidden className="absolute inset-0 -z-10 bg-black/55" />

      <Link
        href="/"
        className="flex items-center gap-2 text-lg font-semibold tracking-tight text-white"
      >
        <LogoMark />
        BillSplit
      </Link>

      {/* The invite as a boarding pass: where you are going, who is aboard, and your seat. */}
      <article className="w-full max-w-md">
        <div className="ticket-top flex flex-col gap-6 rounded-t-2xl bg-surface p-7 pb-8">
          <p className="flex items-center justify-between text-xs text-slate">
            <span>Group invite</span>
            <span>Admit one</span>
          </p>
          {!preview ? (
            <div className="flex flex-col gap-2">
              <h1 className="text-4xl font-semibold tracking-[-0.03em]">Invite not found</h1>
              <p className="text-slate">Check the link, or ask whoever sent it for a new one.</p>
            </div>
          ) : (
            <>
              <h1 className="text-[2.75rem] font-semibold leading-[0.95] tracking-[-0.035em] break-words">
                Join {preview.groupName}
              </h1>
              <dl className="grid grid-cols-3 gap-4">
                <div className={field}>
                  <dt className={term}>Aboard</dt>
                  <dd className={value}>
                    {preview.memberCount} {preview.memberCount === 1 ? "person" : "people"}
                  </dd>
                </div>
                <div className={field}>
                  <dt className={term}>Your seat</dt>
                  <dd className={value}>{preview.placeholderName ?? "New member"}</dd>
                </div>
                <div className={field}>
                  <dt className={term}>Status</dt>
                  <dd
                    className={`${value} ${preview.status === "valid" ? "text-credit" : "text-debit"}`}
                  >
                    {preview.status === "valid" ? "Valid" : "Closed"}
                  </dd>
                </div>
              </dl>
              <p className="text-sm leading-relaxed text-slate">
                {preview.memberCount} {preview.memberCount === 1 ? "person is" : "people are"}{" "}
                already splitting bills here.
                {preview.placeholderName ? (
                  <>
                    {" "}
                    You will take over{" "}
                    <span className="font-medium text-ink">{preview.placeholderName}</span>, so
                    everything already split with that name becomes yours.
                  </>
                ) : null}
              </p>
            </>
          )}
        </div>

        <div className="ticket-stub flex flex-col gap-3 rounded-b-2xl bg-surface p-7 pt-8">
          {!preview ? (
            <Link href="/">
              <Button variant="secondary" className="w-full">
                Go to BillSplit
              </Button>
            </Link>
          ) : preview.status !== "valid" ? (
            <Alert tone="error">
              {STATUS_COPY[preview.status] ?? "This invite cannot be used."}
            </Alert>
          ) : session ? (
            <AcceptButton code={code} />
          ) : (
            <>
              <Link href={`/signup?next=${encodeURIComponent(returnTo)}`}>
                <Button size="lg" className="w-full">
                  Create an account to join
                </Button>
              </Link>
              <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>
                <Button variant="secondary" className="w-full">
                  I already have one
                </Button>
              </Link>
            </>
          )}
        </div>
      </article>
    </main>
  );
}

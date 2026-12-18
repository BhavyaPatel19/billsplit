import Link from "next/link";

export const metadata = { title: "Not found · BillSplit" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      {/* The balance beam at rest: nothing owed either way on a page that doesn't exist. */}
      <span aria-hidden className="relative flex h-6 w-56 items-center">
        <span className="h-1.5 w-full rounded-full bg-line" />
        <span className="absolute left-1/2 h-6 w-0.5 -translate-x-1/2 rounded-full bg-ink" />
        <span className="absolute left-0 -bottom-5 text-xs text-slate">owe</span>
        <span className="absolute right-0 -bottom-5 text-xs text-slate">owed</span>
      </span>
      <div className="mt-4 flex flex-col gap-4">
        <p className="text-sm text-slate">Error 404</p>
        <h1 className="text-[clamp(2.75rem,8vw,5.5rem)] font-semibold leading-[0.95] tracking-[-0.04em]">
          Nothing to split here.
        </h1>
        <p className="max-w-md text-lg text-slate">
          This page doesn&apos;t exist, or the group it belonged to was deleted. Your balances are
          safe.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/dashboard"
          className="inline-flex h-12 items-center rounded-md bg-cobalt px-6 font-medium text-white hover:bg-cobalt/90 dark:text-paper"
        >
          Go to your groups
        </Link>
        <Link
          href="/"
          className="inline-flex h-12 items-center rounded-md border border-line bg-surface px-6 font-medium hover:bg-paper"
        >
          BillSplit home
        </Link>
      </div>
    </main>
  );
}

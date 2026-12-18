import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getServerSession } from "@/lib/session";
import { SignOutButton } from "./sign-out-button";
import { LogoMark } from "@/components/ui/logo-mark";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/login");

  const link =
    "rounded-md px-2.5 py-1.5 text-slate transition-colors hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-cobalt";

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/80 backdrop-blur-xl backdrop-saturate-150 print:hidden">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
          >
            {/* The mark is the balance beam itself: a debit half and a credit half on one axis. */}
            <LogoMark className="h-3 w-6" />
            BillSplit
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Link href="/dashboard" className={link}>
              Overview
            </Link>
            <Link href="/settings" className={link}>
              Settings
            </Link>
            <span className="ml-3 hidden text-slate sm:inline">{session.user.name}</span>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-10 print:max-w-none print:py-0">
        {children}
      </main>
    </div>
  );
}

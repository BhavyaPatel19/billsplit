import { GroupListResponseSchema } from "@billsplit/contracts";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { serverApi } from "@/lib/server-api";
import { getServerSession } from "@/lib/session";
import { LogoMark } from "@/components/ui/logo-mark";
import { BottomTabs, TopBar, UserMenu } from "./app-shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [session, list] = await Promise.all([
    getServerSession(),
    serverApi("/groups", GroupListResponseSchema),
  ]);
  if (!session) redirect("/login");
  const groups = (list?.groups ?? []).map((g) => ({ id: g.id, name: g.name }));
  const { id, name, email } = session.user;

  return (
    <div className="min-h-screen">
      <TopBar>
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/dashboard"
            className="flex min-h-11 items-center gap-2 text-[15px] font-semibold tracking-tight"
          >
            <LogoMark className="h-3 w-6" />
            BillSplit
          </Link>
          <UserMenu user={{ id, name, email }} />
        </div>
      </TopBar>
      {/* On phones the bottom tab bar covers the last 4rem plus the home bar: pad past it. */}
      <main className="mx-auto w-full max-w-6xl px-4 sm:px-6 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-8 sm:py-10 print:max-w-none print:py-0">
        {children}
      </main>
      <BottomTabs groups={groups} />
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { AuthPhoto } from "./auth-photo";
import { LogoMark } from "@/components/ui/logo-mark";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <AuthPhoto />
      <main className="flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <Link
          href="/"
          className="flex items-center gap-2 self-start text-lg font-semibold tracking-tight"
        >
          <LogoMark />
          BillSplit
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-12">
          {children}
        </div>
      </main>
    </div>
  );
}

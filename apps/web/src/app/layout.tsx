import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { SENTRY_META, serverSentryConfig } from "@/lib/sentry";
import "./globals.css";

// Self-hosted at build time, so the CSP's font-src 'self' still holds.
const ledger = Schibsted_Grotesk({
  subsets: ["latin"],
  variable: "--font-ledger",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BillSplit",
  description:
    "Split bills with friends and roommates. Photograph a receipt, tap who had what, settle up.",
};

// "cover" lets the page run under the phone's home bar, so the bottom tab bar can pad itself
// with env(safe-area-inset-bottom) and sit flush.
export const viewport: Viewport = { viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, which the CSP nonce needs: a
  // prerendered page would carry scripts without this request's nonce.
  await headers();
  // Optional browser error tracking: the client reads these tags (see lib/sentry.ts). A DSN is a
  // public value by design; it only allows sending events to the project.
  const sentry = serverSentryConfig();
  return (
    <html lang="en" className={ledger.variable}>
      {sentry ? (
        <head>
          <meta name={SENTRY_META.dsn} content={sentry.dsn} />
          <meta name={SENTRY_META.environment} content={sentry.environment} />
          <meta name={SENTRY_META.release} content={sentry.release} />
        </head>
      ) : null}
      <body>{children}</body>
    </html>
  );
}

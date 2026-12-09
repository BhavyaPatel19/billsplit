import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { SENTRY_META, serverSentryConfig } from "@/lib/sentry";
import "./globals.css";

export const metadata: Metadata = {
  title: "BillSplit",
  description:
    "Split bills with friends and roommates. Photograph a receipt, tap who had what, settle up.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, which the CSP nonce needs: a
  // prerendered page would carry scripts without this request's nonce.
  await headers();
  // Optional browser error tracking: the client reads these tags (see lib/sentry.ts). A DSN is a
  // public value by design; it only allows sending events to the project.
  const sentry = serverSentryConfig();
  return (
    <html lang="en">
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

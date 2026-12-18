"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/sentry-client";
import "./globals.css";

// Last-resort boundary for errors the root layout itself throws. It replaces the whole document,
// so it renders its own <html> and <body>.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center p-6">
        <main className="max-w-sm space-y-4 text-center">
          <h1 className="text-4xl font-semibold tracking-tight">Something went wrong</h1>
          <p className="text-sm text-slate">
            Please try again. If it keeps happening, reload the page.
          </p>
          {error.digest ? (
            <p className="font-mono text-xs text-slate">Reference: {error.digest}</p>
          ) : null}
          <button
            type="button"
            onClick={reset}
            className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

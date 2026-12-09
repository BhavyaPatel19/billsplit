import type * as SentryNext from "@sentry/nextjs";
import { SENTRY_META, sentryOptions } from "./sentry";

// Browser side of the optional Sentry setup. The SDK is imported lazily and only once a DSN has
// been found in the page, so without one nothing is downloaded and no request is made.

let sdk: Promise<typeof SentryNext> | undefined;

function meta(name: string): string | undefined {
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content || undefined;
}

export function startClientErrorTracking() {
  const dsn = meta(SENTRY_META.dsn);
  if (!dsn || sdk) return;
  const config = {
    dsn,
    environment: meta(SENTRY_META.environment) ?? "production",
    release: meta(SENTRY_META.release) ?? "dev",
  };
  sdk = import("@sentry/nextjs").then((Sentry) => {
    Sentry.init(sentryOptions(config, "web-client"));
    return Sentry;
  });
}

/** Reports an error caught by an error boundary (those never reach window.onerror). */
export function reportClientError(error: unknown) {
  void sdk?.then((Sentry) => Sentry.captureException(error));
}

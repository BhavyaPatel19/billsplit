import {
  dsnOrigin,
  scrubBreadcrumb,
  scrubEvent,
  SENTRY_DATA_COLLECTION,
} from "@billsplit/observability/scrub";

/**
 * Optional Sentry error tracking for the web app. Everything is configured at run time from
 * SENTRY_DSN on the web container, so one image works with or without an account:
 *
 * - server: `instrumentation.ts` initialises `@sentry/nextjs` only when SENTRY_DSN is set;
 * - browser: the root layout renders the DSN into `<meta name="sentry-dsn">` and
 *   `instrumentation-client.ts` lazy-loads the SDK only when that tag is present, so the bundle
 *   and the network stay untouched when Sentry is off;
 * - CSP: `proxy.ts` adds the DSN's ingest origin to connect-src only when it is set.
 *
 * `withSentryConfig` is deliberately not used: it rewrites the build (source map upload, a tunnel
 * route, auto-wrapping) and would need a build-time auth token.
 */

export const SENTRY_META = {
  dsn: "sentry-dsn",
  environment: "sentry-environment",
  release: "sentry-release",
} as const;

export interface SentryRuntimeConfig {
  dsn: string;
  environment: string;
  release: string;
}

/** Read on the server at request time; undefined when Sentry is off or the DSN is malformed. */
export function serverSentryConfig(
  env: Record<string, string | undefined> = process.env,
): SentryRuntimeConfig | undefined {
  const dsn = env.SENTRY_DSN;
  if (!dsn || !dsnOrigin(dsn)) return undefined;
  return {
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || "development",
    release: env.APP_VERSION || "dev",
  };
}

/** The origin to allow in connect-src for a DSN, or undefined (Sentry off or DSN malformed). */
export function sentryCspOrigin(dsn: string | undefined): string | undefined {
  return dsnOrigin(dsn);
}

/**
 * Options shared by the server and browser SDKs: errors only (no tracesSampleRate, so tracing is
 * off and no spans are sent), nothing personal.
 */
export function sentryOptions(config: SentryRuntimeConfig, service: "web" | "web-client") {
  return {
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    dataCollection: SENTRY_DATA_COLLECTION,
    maxBreadcrumbs: 30,
    initialScope: { tags: { service } },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

import { SENTRY_DATA_COLLECTION, scrubBreadcrumb, scrubEvent } from "./scrub.js";

export interface ErrorContext {
  /** The X-Request-Id of the request that failed, so a report can be matched to its log line. */
  requestId?: string | undefined;
  tags?: Record<string, string>;
}

/** Where unexpected errors go. The no-op tracker is used whenever no DSN is configured. */
export interface ErrorTracker {
  readonly enabled: boolean;
  captureException(err: unknown, context?: ErrorContext): void;
  /** Sends anything still queued; call before the process exits. */
  flush(timeoutMs?: number): Promise<void>;
}

export const noopErrorTracker: ErrorTracker = {
  enabled: false,
  captureException: () => {},
  flush: () => Promise.resolve(),
};

export interface ErrorTrackingOptions {
  /** Sentry DSN. Empty or unset: nothing is loaded, initialised or sent. */
  dsn?: string | undefined;
  service: "api" | "worker";
  environment: string;
  release: string;
}

/**
 * Error tracking with Sentry, strictly optional. Without a DSN the SDK is not even imported, so
 * tests and local development need no account and make no network calls. With one, only errors
 * are sent (no tracing, no profiling), and every event passes through `scrubEvent`.
 */
export async function initErrorTracking(opts: ErrorTrackingOptions): Promise<ErrorTracker> {
  if (!opts.dsn) return noopErrorTracker;
  const Sentry = await import("@sentry/node");
  Sentry.init({
    dsn: opts.dsn,
    environment: opts.environment,
    release: opts.release,
    dataCollection: SENTRY_DATA_COLLECTION,
    includeLocalVariables: false,
    maxBreadcrumbs: 30,
    initialScope: { tags: { service: opts.service } },
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    // Errors only: no tracesSampleRate, so tracing stays off and no spans are sent.
  });
  return {
    enabled: true,
    captureException(err, context) {
      Sentry.withScope((scope) => {
        if (context?.requestId) scope.setTag("request_id", context.requestId);
        if (context?.tags) scope.setTags(context.tags);
        Sentry.captureException(err);
      });
    },
    async flush(timeoutMs = 2000) {
      await Sentry.flush(timeoutMs);
    },
  };
}

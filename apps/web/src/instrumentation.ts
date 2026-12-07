import type { Instrumentation } from "next";
import { serverSentryConfig, sentryOptions } from "./lib/sentry";

// Server-side error tracking, only when SENTRY_DSN is set (see lib/sentry.ts). Without it the SDK
// is never imported. The proxy runs on Node.js in Next 16, so there is no edge runtime to cover.

export async function register() {
  const config = serverSentryConfig();
  if (!config || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(sentryOptions(config, "web"));
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!serverSentryConfig() || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(error, request, context);
};

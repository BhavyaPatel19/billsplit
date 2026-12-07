import { startClientErrorTracking } from "./lib/sentry-client";

// Browser error tracking, only when the root layout rendered a Sentry DSN (see lib/sentry.ts).
// This module can run before the parser reaches the meta tags in <head>, so wait for them.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startClientErrorTracking, { once: true });
} else {
  startClientErrorTracking();
}

import { describe, expect, it } from "vitest";
import { sentryOptions, serverSentryConfig } from "./sentry";

describe("serverSentryConfig", () => {
  it("is off without a usable DSN", () => {
    expect(serverSentryConfig({})).toBeUndefined();
    expect(serverSentryConfig({ SENTRY_DSN: "" })).toBeUndefined();
    expect(serverSentryConfig({ SENTRY_DSN: "CHANGE_ME" })).toBeUndefined();
  });

  it("reads the DSN, environment and release", () => {
    expect(
      serverSentryConfig({
        SENTRY_DSN: "https://k@o1.ingest.sentry.io/2",
        NODE_ENV: "production",
        APP_VERSION: "abc123",
      }),
    ).toEqual({
      dsn: "https://k@o1.ingest.sentry.io/2",
      environment: "production",
      release: "abc123",
    });
    expect(
      serverSentryConfig({
        SENTRY_DSN: "https://k@o1.ingest.sentry.io/2",
        SENTRY_ENVIRONMENT: "staging",
      })?.environment,
    ).toBe("staging");
  });
});

describe("sentryOptions", () => {
  it("collects nothing personal and scrubs every event", () => {
    const options = sentryOptions(
      { dsn: "https://k@o1.ingest.sentry.io/2", environment: "p", release: "r" },
      "web",
    );
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
    });
    const event = options.beforeSend({
      request: { url: "https://app.test/claim/tok?x=1", cookies: { a: "b" }, data: "{}" },
      user: { id: "u1", email: "a@b.co" },
    });
    expect(event).toEqual({
      request: { url: "https://app.test/claim/:token" },
      user: { id: "u1" },
    });
  });
});

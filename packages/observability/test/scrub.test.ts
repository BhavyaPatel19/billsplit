import { describe, expect, it } from "vitest";
import {
  dsnOrigin,
  redactEmails,
  redactPath,
  redactUrl,
  scrubBreadcrumb,
  scrubEvent,
  type ScrubbableEvent,
} from "../src/scrub.js";

describe("redactPath", () => {
  it("hides the secret segment of token links", () => {
    expect(redactPath("/api/claim-links/AbC123/guests")).toBe("/api/claim-links/:token/guests");
    expect(redactPath("/api/unsubscribe/tok")).toBe("/api/unsubscribe/:token");
    expect(redactPath("/api/invites/code1/accept")).toBe("/api/invites/:token/accept");
    expect(redactPath("/api/auth/reset-password/xyz")).toBe("/api/auth/reset-password/:token");
    expect(redactPath("/claim/tok")).toBe("/claim/:token");
    expect(redactPath("/join/code")).toBe("/join/:token");
  });

  it("leaves ordinary paths alone", () => {
    expect(redactPath("/api/groups/7b1c/expenses")).toBe("/api/groups/7b1c/expenses");
    expect(redactPath("/api/claim-links")).toBe("/api/claim-links");
    expect(redactPath("/")).toBe("/");
  });
});

describe("redactUrl", () => {
  it("drops the query string and fragment and keeps the origin", () => {
    expect(redactUrl("https://app.test/api/auth/verify-email?token=secret#x")).toBe(
      "https://app.test/api/auth/verify-email",
    );
    expect(redactUrl("https://app.test/claim/tok?x=1")).toBe("https://app.test/claim/:token");
    expect(redactUrl("/api/me?email=a@b.co")).toBe("/api/me");
  });
});

describe("redactEmails", () => {
  it("replaces every address", () => {
    expect(redactEmails("user ana.b+x@example.co.uk not found, cc bo@x.io")).toBe(
      "user [email] not found, cc [email]",
    );
    expect(redactEmails("no address here @ all")).toBe("no address here @ all");
  });

  it("handles neighbouring and malformed addresses", () => {
    expect(redactEmails("a@b.co,c@d.io;<e@f.org>")).toBe("[email],[email];<[email]>");
    expect(redactEmails("a@b@c.com")).toBe("a@[email]");
    expect(redactEmails("root@localhost @x.com")).toBe("root@localhost @x.com");
  });

  it("stays fast on long hostile input", () => {
    const start = performance.now();
    redactEmails("!".repeat(200_000));
    redactEmails("a@".repeat(100_000));
    redactEmails(`a@${"-".repeat(200_000)}`);
    redactUrl(`a://${".".repeat(200_000)}\n`);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe("scrubEvent", () => {
  it("removes bodies, cookies, query strings, auth headers and personal data", () => {
    const event: ScrubbableEvent = {
      message: "failed for ana@example.com",
      logentry: { message: "login %s", params: ["ana@example.com"] },
      exception: { values: [{ value: "duplicate key ana@example.com" }] },
      transaction: "GET /api/claim-links/secret-token",
      request: {
        url: "https://app.test/api/unsubscribe/tok?u=1",
        method: "POST",
        data: '{"password":"hunter2"}',
        query_string: "u=1",
        cookies: { "billsplit.session_token": "s" },
        env: { REMOTE_ADDR: "1.2.3.4" },
        headers: {
          Authorization: "Bearer abc",
          Cookie: "billsplit.session_token=s",
          "X-Forwarded-For": "1.2.3.4",
          "User-Agent": "test",
          "X-Request-Id": "req-1",
          Referer: "https://app.test/claim/tok?x=1",
        },
      },
      user: { id: "u1", email: "ana@example.com", ip_address: "1.2.3.4", username: "ana" },
      breadcrumbs: [
        {
          message: "sent to bo@example.com",
          data: { url: "https://hibp.test/range/ABCDE?x=1", method: "GET", body: "secret" },
        },
      ],
    };

    const out = scrubEvent(event);
    expect(out.message).toBe("failed for [email]");
    expect(out.logentry).toEqual({ message: "login %s" });
    expect(out.exception?.values?.[0]?.value).toBe("duplicate key [email]");
    expect(out.transaction).toBe("GET /api/claim-links/:token");
    expect(out.request).toEqual({
      url: "https://app.test/api/unsubscribe/:token",
      method: "POST",
      headers: {
        "user-agent": "test",
        "x-request-id": "req-1",
        referer: "https://app.test/claim/:token",
      },
    });
    expect(out.user).toEqual({ id: "u1" });
    expect(out.breadcrumbs).toEqual([
      { message: "sent to [email]", data: { url: "https://hibp.test/range/ABCDE", method: "GET" } },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/hunter2|session_token|Bearer|1\.2\.3\.4|example\.com/);
  });

  it("scrubs framework contexts and extras", () => {
    const out = scrubEvent({
      contexts: {
        nextjs: { request_path: "/claim/s3cret", router_path: "/claim/[token]" },
        runtime: { name: "node" },
      },
      extra: { note: "for ana@example.com", url: "https://x.test/unsubscribe/tok?y=1", n: 3 },
    });
    expect(out.contexts).toEqual({
      nextjs: { request_path: "/claim/:token", router_path: "/claim/[token]" },
      runtime: { name: "node" },
    });
    expect(out.extra).toEqual({
      note: "for [email]",
      url: "https://x.test/unsubscribe/:token",
      n: 3,
    });
  });

  it("copes with a minimal event", () => {
    expect(scrubEvent({})).toEqual({});
    expect(scrubEvent({ user: { email: "a@b.co" } }).user).toEqual({});
  });
});

describe("scrubBreadcrumb", () => {
  it("keeps navigation targets without their tokens", () => {
    expect(scrubBreadcrumb({ data: { from: "/claim/abc", to: "/dashboard?tab=1" } })).toEqual({
      data: { from: "/claim/:token", to: "/dashboard" },
    });
  });
});

describe("dsnOrigin", () => {
  it("returns the ingest origin without the public key", () => {
    expect(dsnOrigin("https://abc123@o42.ingest.us.sentry.io/4507")).toBe(
      "https://o42.ingest.us.sentry.io",
    );
  });

  it("is undefined when unset or malformed", () => {
    expect(dsnOrigin(undefined)).toBeUndefined();
    expect(dsnOrigin("")).toBeUndefined();
    expect(dsnOrigin("not a url")).toBeUndefined();
    expect(dsnOrigin("javascript:alert(1)")).toBeUndefined();
  });
});

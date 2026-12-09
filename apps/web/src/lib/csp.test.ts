import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";
import { sentryCspOrigin } from "./sentry";

const directive = (csp: string, name: string) =>
  csp.split("; ").find((d) => d.startsWith(`${name} `));

describe("buildCsp", () => {
  it("only runs scripts carrying this request's nonce in production", () => {
    const csp = buildCsp({
      nonce: "abc",
      dev: false,
      receiptsOrigin: "https://b.s3.us-west-2.amazonaws.com",
    });
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(directive(csp, "img-src")).toBe(
      "img-src 'self' data: blob: https://b.s3.us-west-2.amazonaws.com",
    );
    expect(directive(csp, "connect-src")).toBe(
      "connect-src 'self' https://b.s3.us-west-2.amazonaws.com",
    );
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("allows the Sentry ingest origin only when a DSN is configured", () => {
    const off = buildCsp({ nonce: "n", dev: false });
    expect(directive(off, "connect-src")).toBe("connect-src 'self'");
    expect(off).not.toContain("sentry");

    const on = buildCsp({
      nonce: "n",
      dev: false,
      receiptsOrigin: "https://b.s3.us-west-2.amazonaws.com",
      sentryOrigin: sentryCspOrigin("https://pubkey@o42.ingest.us.sentry.io/4507"),
    });
    expect(directive(on, "connect-src")).toBe(
      "connect-src 'self' https://b.s3.us-west-2.amazonaws.com https://o42.ingest.us.sentry.io",
    );
    // The public key never ends up in a header, and scripts still need the nonce.
    expect(on).not.toContain("pubkey");
    expect(directive(on, "script-src")).toBe("script-src 'self' 'nonce-n' 'strict-dynamic'");
  });

  it("ignores a malformed DSN instead of widening the policy", () => {
    expect(sentryCspOrigin("not a url")).toBeUndefined();
    expect(sentryCspOrigin(undefined)).toBeUndefined();
    const csp = buildCsp({ nonce: "n", dev: false, sentryOrigin: sentryCspOrigin("*") });
    expect(directive(csp, "connect-src")).toBe("connect-src 'self'");
  });

  it("allows React Refresh in development", () => {
    const csp = buildCsp({ nonce: "n", dev: true, receiptsOrigin: "http://localhost:9000" });
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' http://localhost:9000 ws:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});

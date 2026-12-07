import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schema } from "@billsplit/db";
import {
  cookiesOf,
  request,
  signUpVerified,
  startTestContext,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
let cara = "";
let secret = "";
let backupCodes: string[] = [];

const PASSWORD = "Cara-passphrase-123";

const api = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  request(ctx.app, path, init);

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), the same defaults authenticator apps use. */
function totp(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

/** True when a response set a non-empty session cookie (a sign-out sets an empty one). */
const hasSession = (cookie: string) => /session_token=[^;\s]/.test(cookie);

/** Better Auth rotates the session on every two-factor change; keep the newest cookie. */
const rotate = (res: Response) => {
  const next = cookiesOf(res);
  if (hasSession(next)) cara = next;
};

const signIn = () =>
  api("/api/auth/sign-in/email", { body: { email: "cara@example.com", password: PASSWORD } });

beforeAll(async () => {
  ctx = await startTestContext();
  cara = await signUpVerified(ctx, "Cara", "cara@example.com");
});

afterAll(async () => {
  await ctx?.stop();
});

describe("two-factor (TOTP)", () => {
  it("needs the password to start setup", async () => {
    const res = await api("/api/auth/two-factor/enable", {
      cookie: cara,
      body: { password: "wrong-password-000" },
    });
    expect(res.status).toBe(400);
  });

  it("does not gate sign-in until the first code is confirmed", async () => {
    const res = await api("/api/auth/two-factor/enable", {
      cookie: cara,
      body: { password: PASSWORD },
    });
    expect(res.status).toBe(200);
    rotate(res);
    const body = (await res.json()) as { totpURI: string; backupCodes: string[] };
    const uri = new URL(body.totpURI);
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.searchParams.get("issuer")).toBe("BillSplit");
    secret = uri.searchParams.get("secret")!;
    backupCodes = body.backupCodes;
    expect(backupCodes).toHaveLength(10);

    // Setup started but not verified: password alone still signs in.
    const login = await signIn();
    expect(((await login.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBeFalsy();
    expect(hasSession(cookiesOf(login))).toBe(true);
  });

  it("turns on after a valid code and stores the secret encrypted", async () => {
    const res = await api("/api/auth/two-factor/verify-totp", {
      cookie: cara,
      body: { code: totp(secret) },
    });
    expect(res.status).toBe(200);
    rotate(res);

    const [user] = await ctx.db.db
      .select({ id: schema.users.id, on: schema.users.twoFactorEnabled })
      .from(schema.users)
      .where(eq(schema.users.email, "cara@example.com"));
    expect(user!.on).toBe(true);
    const [row] = await ctx.db.db
      .select()
      .from(schema.twoFactors)
      .where(eq(schema.twoFactors.userId, user!.id));
    expect(row!.verified).toBe(true);
    expect(row!.secret).not.toContain(secret);
    for (const code of backupCodes) expect(row!.backupCodes).not.toContain(code);

    const exported = await (await api("/api/me/export", { cookie: cara })).text();
    expect(
      (JSON.parse(exported) as { user: { twoFactorEnabled: boolean } }).user.twoFactorEnabled,
    ).toBe(true);
    expect(exported).not.toContain(secret);
    expect(exported).not.toContain(row!.secret);
  });

  it("asks for a code after the password and issues no session until then", async () => {
    const login = await signIn();
    expect(login.status).toBe(200);
    expect(((await login.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(true);
    const pending = cookiesOf(login);
    expect(hasSession(pending)).toBe(false);

    const wrong = await api("/api/auth/two-factor/verify-totp", {
      cookie: pending,
      body: { code: totp(secret) === "000000" ? "111111" : "000000" },
    });
    expect(wrong.status).toBe(401);

    const ok = await api("/api/auth/two-factor/verify-totp", {
      cookie: pending,
      body: { code: totp(secret) },
    });
    expect(ok.status).toBe(200);
    const session = cookiesOf(ok);
    expect(hasSession(session)).toBe(true);
    const me = (await (await api("/api/auth/get-session", { cookie: session })).json()) as {
      user: { email: string };
    };
    expect(me.user.email).toBe("cara@example.com");
  });

  it("accepts each backup code exactly once", async () => {
    const first = cookiesOf(await signIn());
    const used = await api("/api/auth/two-factor/verify-backup-code", {
      cookie: first,
      body: { code: backupCodes[0] },
    });
    expect(used.status).toBe(200);
    expect(hasSession(cookiesOf(used))).toBe(true);

    const second = cookiesOf(await signIn());
    const reused = await api("/api/auth/two-factor/verify-backup-code", {
      cookie: second,
      body: { code: backupCodes[0] },
    });
    expect(reused.status).toBe(401);
  });

  it("needs the password to turn off", async () => {
    const wrong = await api("/api/auth/two-factor/disable", {
      cookie: cara,
      body: { password: "wrong-password-000" },
    });
    expect(wrong.status).toBe(400);

    const ok = await api("/api/auth/two-factor/disable", {
      cookie: cara,
      body: { password: PASSWORD },
    });
    expect(ok.status).toBe(200);
    rotate(ok);
    const login = await signIn();
    expect(((await login.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBeFalsy();
    expect(hasSession(cookiesOf(login))).toBe(true);
  });
});

describe("passkeys", () => {
  it("only offers registration to a signed-in user, for this app's host", async () => {
    const anon = await api("/api/auth/passkey/generate-register-options");
    expect(anon.status).toBe(401);

    const res = await api("/api/auth/passkey/generate-register-options", { cookie: cara });
    expect(res.status).toBe(200);
    const options = (await res.json()) as {
      challenge: string;
      rp: { id: string; name: string };
      user: { name: string };
    };
    expect(options.rp).toEqual({ id: "localhost", name: "BillSplit" });
    expect(options.user.name).toBe("cara@example.com");
    expect(options.challenge.length).toBeGreaterThan(20);
  });

  it("lists no passkeys for a new user and rejects an unknown credential at sign-in", async () => {
    const list = await api("/api/auth/passkey/list-user-passkeys", { cookie: cara });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual([]);

    const opts = await api("/api/auth/passkey/generate-authenticate-options");
    expect(opts.status).toBe(200);
    const bogus = await api("/api/auth/passkey/verify-authentication", {
      cookie: cookiesOf(opts),
      body: {
        response: {
          id: "bm90LWEtY3JlZGVudGlhbA",
          rawId: "bm90LWEtY3JlZGVudGlhbA",
          type: "public-key",
          response: { clientDataJSON: "e30", authenticatorData: "AA", signature: "AA" },
          clientExtensionResults: {},
        },
      },
    });
    expect(bogus.status).toBeGreaterThanOrEqual(400);
    expect(hasSession(cookiesOf(bogus))).toBe(false);
  });
});

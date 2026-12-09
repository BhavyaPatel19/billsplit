import { describe, expect, it } from "vitest";
import { cleanTotpCode, groupSecret, parseTotpUri } from "./totp";

describe("parseTotpUri", () => {
  it("reads the secret and account from an authenticator URI", () => {
    expect(
      parseTotpUri(
        "otpauth://totp/BillSplit:cara%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=BillSplit&digits=6&period=30",
      ),
    ).toEqual({ secret: "JBSWY3DPEHPK3PXP", account: "cara@example.com" });
  });

  it("rejects anything that is not an otpauth URI with a secret", () => {
    expect(parseTotpUri("https://example.com/?secret=X")).toBeNull();
    expect(parseTotpUri("otpauth://totp/BillSplit:a")).toBeNull();
    expect(parseTotpUri("not a url")).toBeNull();
  });
});

describe("groupSecret", () => {
  it("splits into groups of four", () => {
    expect(groupSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(groupSecret("ABCDEF")).toBe("ABCD EF");
  });
});

describe("cleanTotpCode", () => {
  it("keeps up to six digits from pasted text", () => {
    expect(cleanTotpCode("123 456")).toBe("123456");
    expect(cleanTotpCode("12-34-56-78")).toBe("123456");
    expect(cleanTotpCode("abc")).toBe("");
  });
});

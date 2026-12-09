/** The parts of an otpauth:// URI that the setup screen shows. */
export function parseTotpUri(uri: string): { secret: string; account: string } | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (url.protocol !== "otpauth:") return null;
  const secret = url.searchParams.get("secret");
  if (!secret) return null;
  const label = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  const account = label.includes(":") ? label.slice(label.indexOf(":") + 1) : label;
  return { secret, account };
}

/** Groups a base32 secret in fours so it can be typed by hand ("ABCD EFGH ..."). */
export function groupSecret(secret: string): string {
  return (
    secret
      .replace(/\s+/g, "")
      .match(/.{1,4}/g)
      ?.join(" ") ?? ""
  );
}

/** Keeps the digits of a typed or pasted code, at most six. */
export function cleanTotpCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, 6);
}

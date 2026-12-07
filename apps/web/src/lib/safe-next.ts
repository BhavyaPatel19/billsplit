/**
 * A post-sign-in redirect target that stays on this site. Only plain absolute paths pass:
 * "//host" and "/\host" are protocol-relative to browsers (which treat "\" as "/"), and
 * control characters can be stripped by the URL parser into the same shapes.
 */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/")) return fallback;
  if (next[1] === "/" || next[1] === "\\") return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const url = new URL(next, "http://placeholder.invalid");
    if (url.origin !== "http://placeholder.invalid") return fallback;
  } catch {
    return fallback;
  }
  return next;
}

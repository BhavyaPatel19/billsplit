/**
 * PII scrubbing shared by the API, the worker and the web app. Everything here is pure and has
 * no dependencies, so the browser bundle can use it too.
 *
 * What never leaves the process: request bodies, cookies, auth headers, query strings, email
 * addresses, and the secret tokens that sit in some URL paths (claim links, invites, unsubscribe
 * and password-reset links).
 */

/** Path segments that are followed by a bearer-style secret. */
const TOKEN_PARENTS = new Set([
  "claim-links",
  "claim",
  "invites",
  "join",
  "unsubscribe",
  "reset-password",
]);

const EMAIL_LOCAL_CHAR = /[\w.!#$%&'*+/=?^`{|}~-]/;
const EMAIL_LABEL_CHAR = /[A-Za-z0-9-]/;

/** Request headers worth keeping on an error report; everything else is dropped. */
const SAFE_HEADERS = new Set([
  "accept",
  "content-length",
  "content-type",
  "host",
  "referer",
  "user-agent",
  "x-request-id",
]);

/** Replaces the secret segment after /claim-links/, /invites/, /unsubscribe/ and friends. */
export function redactPath(pathname: string): string {
  const parts = pathname.split("/");
  for (let i = 1; i < parts.length; i++) {
    const parent = parts[i - 1];
    const part = parts[i];
    // Route patterns such as /claim/[token] or /claim-links/:token are kept as they are.
    if (parent && TOKEN_PARENTS.has(parent) && part && !/^[:[]/.test(part)) parts[i] = ":token";
  }
  return parts.join("/");
}

/** Drops the query string and fragment, and redacts token segments, from a URL or path. */
export function redactUrl(url: string): string {
  const cut = url.search(/[?#]/);
  const base = cut === -1 ? url : url.slice(0, cut);
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(base);
  if (!scheme) return redactPath(base);
  const pathStart = base.indexOf("/", scheme[0].length);
  return pathStart === -1 ? base : base.slice(0, pathStart) + redactPath(base.slice(pathStart));
}

/** Where the domain (two or more dot-separated labels) starting at `from` ends, or -1 if none does. */
function domainEnd(text: string, from: number): number {
  let end = -1;
  for (let i = from, labelStart = from, labels = 0; ; i++) {
    if (EMAIL_LABEL_CHAR.test(text.charAt(i))) continue;
    if (i === labelStart) return end;
    if (++labels >= 2) end = i;
    if (text.charAt(i) !== ".") return end;
    labelStart = i + 1;
  }
}

/**
 * Replaces email addresses. Works outwards from each "@" instead of using one regex, which would
 * take quadratic time on long runs of local-part characters (error text can be attacker-supplied).
 */
export function redactEmails(text: string): string {
  let out = "";
  let done = 0;
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    let start = at;
    while (start > done && EMAIL_LOCAL_CHAR.test(text.charAt(start - 1))) start--;
    if (start === at) continue;
    const end = domainEnd(text, at + 1);
    if (end === -1) continue;
    out += `${text.slice(done, start)}[email]`;
    done = end;
  }
  return out + text.slice(done);
}

// Structural subset of Sentry's Event and Breadcrumb types, so this module needs no Sentry import.
export interface ScrubbableBreadcrumb {
  message?: string;
  data?: Record<string, unknown>;
}

export interface ScrubbableEvent {
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  exception?: { values?: { value?: string }[] };
  request?: {
    url?: string;
    method?: string;
    data?: unknown;
    query_string?: unknown;
    cookies?: unknown;
    env?: unknown;
    headers?: Record<string, string>;
  };
  user?: { id?: string | number; [key: string]: unknown };
  breadcrumbs?: ScrubbableBreadcrumb[];
  transaction?: string;
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
}

export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(crumb: B): B {
  if (crumb.message) crumb.message = redactEmails(crumb.message);
  if (crumb.data) {
    const { url, from, to, method, status_code } = crumb.data;
    const kept: Record<string, unknown> = {};
    if (typeof url === "string") kept.url = redactUrl(url);
    if (typeof from === "string") kept.from = redactUrl(from);
    if (typeof to === "string") kept.to = redactUrl(to);
    if (typeof method === "string") kept.method = method;
    if (typeof status_code === "number") kept.status_code = status_code;
    crumb.data = kept;
  }
  return crumb;
}

/** Strips PII from an error event in place (and returns it), as a Sentry `beforeSend`. */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  if (event.message) event.message = redactEmails(event.message);
  if (event.logentry) {
    if (event.logentry.message) event.logentry.message = redactEmails(event.logentry.message);
    delete event.logentry.params;
  }
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redactEmails(ex.value);
  }
  if (event.transaction) event.transaction = redactUrl(event.transaction);

  if (event.request) {
    const req = event.request;
    delete req.data;
    delete req.query_string;
    delete req.cookies;
    delete req.env;
    if (req.url) req.url = redactUrl(req.url);
    if (req.headers) {
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        const key = name.toLowerCase();
        if (SAFE_HEADERS.has(key)) {
          headers[key] = key === "referer" ? redactUrl(value) : value;
        }
      }
      req.headers = headers;
    }
  }

  // Only an opaque id identifies a person; no email, name or IP address.
  if (event.user) {
    const id = event.user.id;
    event.user = id === undefined ? {} : { id };
  }

  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  if (event.extra) scrubStrings(event.extra);
  // Framework contexts carry the raw request path, e.g. contexts.nextjs.request_path.
  for (const ctx of Object.values(event.contexts ?? {})) {
    if (ctx && typeof ctx === "object") scrubStrings(ctx as Record<string, unknown>);
  }
  return event;
}

/** Redacts emails in every string value, and tokens and query strings in URL-like ones. */
function scrubStrings(record: Record<string, unknown>) {
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "string") continue;
    record[key] = /path|url|uri/i.test(key) ? redactEmails(redactUrl(value)) : redactEmails(value);
  }
}

/**
 * Sentry's `dataCollection` option (v11 replaced `sendDefaultPii` with it): collect nothing about
 * the person, no cookies, bodies, query strings, local variables or queue payloads, and only the
 * harmless request headers. `scrubEvent` still runs afterwards as a second line of defence.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: [...SAFE_HEADERS] }, response: false },
  httpBodies: [] as never[],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  graphQL: { document: false, variables: false },
};

/** `https://<key>@o1.ingest.sentry.io/2` -> `https://o1.ingest.sentry.io`; undefined if invalid. */
export function dsnOrigin(dsn: string | undefined): string | undefined {
  if (!dsn) return undefined;
  try {
    const url = new URL(dsn);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

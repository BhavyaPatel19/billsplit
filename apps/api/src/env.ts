import { z } from "zod";

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    APP_VERSION: z.string().default("dev"),
    /** Sentry error tracking. Unset or empty: off, and the SDK is never loaded. */
    SENTRY_DSN: z
      .string()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.url().optional()),
    /** Environment name on Sentry events; defaults to NODE_ENV. */
    SENTRY_ENVIRONMENT: z.string().optional(),

    /** Public origin of the web app; used for links in emails and as the auth base URL origin. */
    APP_URL: z.url().default("http://localhost:3000"),
    /** Extra origins allowed to call the API with credentials (the web app origin is always allowed). */
    CORS_ORIGINS: z
      .string()
      .default("")
      .transform((s) =>
        s
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
      ),

    DATABASE_URL: z.url(),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

    BETTER_AUTH_SECRET: z
      .string()
      .min(32, "must be at least 32 characters (openssl rand -base64 32)"),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),

    EMAIL_TRANSPORT: z.enum(["smtp", "ses", "log"]).optional(),
    EMAIL_FROM: z.string().default("BillSplit <no-reply@localhost>"),
    /** smtp://host:port (Mailpit locally). */
    SMTP_URL: z.string().default("smtp://localhost:1025"),
    AWS_REGION: z.string().optional(),

    /** Valkey/Redis for background jobs. Unset: confirmed receipts are only logged, not queued. */
    REDIS_URL: z.url().optional(),

    /** Private bucket for receipt images. Unset: receipt endpoints answer 503. */
    RECEIPTS_BUCKET: z.string().optional(),
    /** S3-compatible endpoint the API reaches (RustFS locally); unset in AWS. */
    S3_ENDPOINT: z.url().optional(),
    /** Endpoint browsers reach, used to sign URLs; defaults to S3_ENDPOINT. */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    /** Static keys for local S3 only; in AWS the instance role supplies credentials. */
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
    /** Path-style URLs (bucket in the path); defaults to on when S3_ENDPOINT is set. */
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === "true")),

    /** Public demo: photo uploads are refused and only the built-in sample receipts work. */
    RECEIPTS_DEMO_MODE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    /** Photo uploads each user may start per rolling 24 hours, so OCR spend stays bounded. */
    RECEIPT_DAILY_SCAN_LIMIT: z.coerce.number().int().nonnegative().default(20),
    /** Sample receipts per user per 24 hours; free to extract but still cost worker time. */
    RECEIPT_DAILY_SAMPLE_LIMIT: z.coerce.number().int().nonnegative().default(30),

    /**
     * The group assistant. `claude`: Claude Haiku answers questions about a group (needs
     * ANTHROPIC_API_KEY). `fixture`: canned answers from the same facts, no model, no cost.
     * `off`: the assistant answers 503. Defaults to `claude` when a key is set, else `off`.
     */
    ASSISTANT_PROVIDER: z.enum(["claude", "fixture", "off"]).optional(),
    ANTHROPIC_API_KEY: z
      .string()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    /** Questions each user may ask the assistant per rolling 24 hours, so spend stays bounded. */
    ASSISTANT_DAILY_LIMIT: z.coerce.number().int().nonnegative().default(20),

    /**
     * Where exchange rates come from. `frankfurter`: ECB reference rates from a free public API
     * (no sign-up or key). `fixture`: built-in fixed rates, for offline development.
     */
    FX_PROVIDER: z.enum(["frankfurter", "fixture"]).default("frankfurter"),
    FX_API_URL: z.url().default("https://api.frankfurter.dev/v1"),

    /** Weekly "you owe" emails. Off: never scheduled (tests trigger them by hand). */
    REMINDERS_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    /**
     * Refuse passwords found in breaches (Have I Been Pwned range API: only the first five
     * characters of the SHA-1 leave the server). Defaults to on in production.
     */
    HIBP_ENABLED: z.enum(["true", "false"]).optional(),
    /**
     * Per-IP limits on public and token endpoints, and Better Auth's limits on sign-in, sign-up
     * and two-factor codes. Defaults to on in production.
     */
    RATE_LIMITS_ENABLED: z.enum(["true", "false"]).optional(),
    /** Post recurring expenses on a schedule. Off: tests post them by hand. */
    RECURRING_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    /** Days between reminder emails to the same person. */
    REMINDER_INTERVAL_DAYS: z.coerce.number().int().positive().default(7),
    /** Debts below this many cents are not worth a reminder. */
    REMINDER_MIN_CENTS: z.coerce.number().int().nonnegative().default(100),
  })
  .transform((e) => ({
    ...e,
    EMAIL_TRANSPORT:
      e.EMAIL_TRANSPORT ?? (e.NODE_ENV === "production" ? ("ses" as const) : ("smtp" as const)),
    CORS_ORIGINS: Array.from(new Set([e.APP_URL, ...e.CORS_ORIGINS])),
    HIBP_ENABLED:
      e.HIBP_ENABLED === undefined ? e.NODE_ENV === "production" : e.HIBP_ENABLED === "true",
    RATE_LIMITS_ENABLED:
      e.RATE_LIMITS_ENABLED === undefined
        ? e.NODE_ENV === "production"
        : e.RATE_LIMITS_ENABLED === "true",
  }));

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}

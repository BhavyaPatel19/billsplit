import { serve } from "@hono/node-server";
import { createDb } from "@billsplit/db";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { createMailer } from "./email.js";
import { loadEnv } from "./env.js";
import { FixtureFxProvider, FrankfurterFxProvider, FxRates } from "./fx.js";
import { createReceiptJobs } from "./jobs.js";
import { createLogger } from "./logger.js";
import { Notifier } from "./notifications.js";
import { RecurringPoster } from "./recurring.js";
import { initErrorTracking } from "@billsplit/observability/node";
import { createReceiptStorage } from "@billsplit/storage";

const env = loadEnv();
const logger = createLogger(env);
const errorTracker = await initErrorTracking({
  dsn: env.SENTRY_DSN,
  service: "api",
  environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
  release: env.APP_VERSION,
});
const dbHandle = createDb({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
const mailer = createMailer(env, logger);
const auth = createAuth({ env, db: dbHandle.db, mailer, logger });
const storage = env.RECEIPTS_BUCKET
  ? createReceiptStorage({
      bucket: env.RECEIPTS_BUCKET,
      region: env.AWS_REGION,
      endpoint: env.S3_ENDPOINT,
      publicEndpoint: env.S3_PUBLIC_ENDPOINT,
      accessKey: env.S3_ACCESS_KEY,
      secretKey: env.S3_SECRET_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    })
  : null;
const jobs = createReceiptJobs(env, logger);
const notifier = new Notifier(dbHandle.db, mailer, env, logger);
const recurring = new RecurringPoster(dbHandle.db, notifier, logger);
const fx = new FxRates(
  dbHandle.db,
  env.FX_PROVIDER === "fixture"
    ? new FixtureFxProvider()
    : new FrankfurterFxProvider(env.FX_API_URL),
  logger,
);
const app = createApp({
  env,
  logger,
  db: dbHandle.db,
  auth,
  storage,
  jobs,
  notifier,
  recurring,
  errorTracker,
  fx,
});

// Recurring expenses: on start, then every 15 minutes. Postings are dated by their schedule, so
// the run time only decides how soon after midnight UTC a bill appears.
const postRecurring = () =>
  recurring
    .postDue()
    .then((posted) => {
      if (posted > 0) logger.info({ posted }, "recurring expenses posted");
    })
    .catch((err: unknown) => {
      logger.error({ err }, "recurring run failed");
      errorTracker.captureException(err, { tags: { task: "recurring" } });
    });
if (env.RECURRING_ENABLED) void postRecurring();
const recurringTimer = env.RECURRING_ENABLED
  ? setInterval(() => void postRecurring(), 900_000)
  : null;
recurringTimer?.unref();

// Reminders: checked hourly; each person still gets at most one per REMINDER_INTERVAL_DAYS.
const reminders = env.REMINDERS_ENABLED
  ? setInterval(() => {
      notifier
        .sendReminders()
        .then((sent) => {
          if (sent > 0) logger.info({ sent }, "reminder emails sent");
        })
        .catch((err: unknown) => {
          logger.error({ err }, "reminder run failed");
          errorTracker.captureException(err, { tags: { task: "reminders" } });
        });
    }, 3_600_000)
  : null;
reminders?.unref();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(
    {
      port: info.port,
      env: env.NODE_ENV,
      email: env.EMAIL_TRANSPORT,
      appUrl: env.APP_URL,
      receipts: env.RECEIPTS_BUCKET ?? "disabled",
      queue: env.REDIS_URL ? "bullmq" : "log",
      fx: env.FX_PROVIDER,
    },
    "api listening",
  );
});

function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  if (reminders) clearInterval(reminders);
  if (recurringTimer) clearInterval(recurringTimer);
  server.close((err) => {
    void notifier
      .idle()
      .then(() => Promise.all([dbHandle.close(), jobs.close(), errorTracker.flush()]))
      .finally(() => {
        if (err) {
          logger.error({ err }, "error during shutdown");
          process.exit(1);
        }
        process.exit(0);
      });
  });
  // Force exit if connections do not drain in time.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

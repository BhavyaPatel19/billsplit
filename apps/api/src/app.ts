import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { ClaimEvents } from "./lib/claim-events.js";
import { ApiError } from "./lib/errors.js";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { openAPIRouteHandler } from "hono-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import type { Db } from "@billsplit/db";
import type { ReadinessCheck } from "@billsplit/contracts";
import type { Auth } from "./auth.js";
import type { ReceiptStorage } from "@billsplit/storage";
import type { Env } from "./env.js";
import type { FxRates } from "./fx.js";
import type { ReceiptJobs } from "./jobs.js";
import type { Logger } from "./logger.js";
import type { Notifier } from "./notifications.js";
import type { RecurringPoster } from "./recurring.js";
import { noopErrorTracker, type ErrorTracker } from "@billsplit/observability/node";
import { routePath } from "hono/route";
import { RateLimiter } from "./middleware/rate-limit.js";
import { requestLog } from "./middleware/request-log.js";
import { sessionMiddleware, type SessionVariables } from "./middleware/session.js";
import { activityRoutes } from "./routes/activity.js";
import { claimRoutes } from "./routes/claims.js";
import { healthRoutes } from "./routes/health.js";
import { householdRoutes } from "./routes/household.js";
import { insightRoutes } from "./routes/insights.js";
import { commentRoutes } from "./routes/comments.js";
import { expenseRoutes } from "./routes/expenses.js";
import { fxRoutes } from "./routes/fx.js";
import { groupRoutes } from "./routes/groups.js";
import { inviteRoutes } from "./routes/invites.js";
import { meRoutes } from "./routes/me.js";
import { unsubscribeRoutes } from "./routes/unsubscribe.js";
import { metaRoutes } from "./routes/meta.js";
import { pantryRoutes } from "./routes/pantry.js";
import { receiptRoutes } from "./routes/receipts.js";
import { reportRoutes } from "./routes/report.js";
import { assistantRoutes } from "./routes/assistant.js";
import { createAssistant, type AssistantProvider } from "./lib/assistant-provider.js";
import { searchRoutes } from "./routes/search.js";
import { recurringRoutes } from "./routes/recurring.js";

export interface AppDeps {
  env: Env;
  logger: Logger;
  db: Db;
  auth: Auth;
  /** Null when no bucket is configured; receipt endpoints then answer 503. */
  storage: ReceiptStorage | null;
  jobs: ReceiptJobs;
  notifier: Notifier;
  recurring: RecurringPoster;
  /** Unexpected (500) errors are reported here; a no-op unless SENTRY_DSN is set. */
  errorTracker?: ErrorTracker;
  /** Daily exchange rates for amounts in another currency than a group's. */
  fx: FxRates;
  /** Answers questions about a group. Built from env when left out; null when it is off. */
  assistant?: AssistantProvider | null;
  startedAt?: Date;
}

export type AppVariables = SessionVariables;

export function createApp({
  env,
  logger,
  db,
  auth,
  storage,
  jobs,
  notifier,
  recurring,
  errorTracker = noopErrorTracker,
  fx,
  assistant = createAssistant(env),
  startedAt = new Date(),
}: AppDeps) {
  // Everything lives under /api so the reverse proxy and Next.js rewrites forward the prefix as-is.
  const app = new Hono<{ Variables: AppVariables }>().basePath("/api");

  // Accepts the caller's X-Request-Id (letters, digits, -, _ and =; up to 255 characters) or makes
  // a UUID, echoes it on the response, and tags the request log line and any error report.
  app.use(requestId());
  app.use(secureHeaders());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      exposeHeaders: ["X-Request-Id"],
    }),
  );

  app.use(requestLog(logger));

  // Per-IP limits. Better Auth limits its own routes (sign-in, sign-up, reset) separately.
  const limiter = new RateLimiter(env.RATE_LIMITS_ENABLED);
  const minute = 60_000;
  app.use("*", limiter.middleware({ name: "all", windowMs: minute, max: 600 }));
  // Claim links and invites are opened by people without accounts, holding only a token.
  app.use("/claim-links/*", limiter.middleware({ name: "claim", windowMs: minute, max: 60 }));
  app.use(
    "/claim-links/:token/guests",
    limiter.middleware({ name: "claim-guest", windowMs: minute, max: 10, methods: ["POST"] }),
  );
  app.use("/invites/*", limiter.middleware({ name: "invite", windowMs: minute, max: 30 }));
  app.use("/unsubscribe/*", limiter.middleware({ name: "unsubscribe", windowMs: minute, max: 20 }));
  // Each new day or currency asked for can mean a call to the free public FX source.
  app.use("/groups/:id/fx", limiter.middleware({ name: "fx", windowMs: minute, max: 60 }));

  const dbProbe = async (): Promise<ReadinessCheck> => {
    const start = performance.now();
    try {
      await db.execute(sql`select 1`);
      return { name: "postgres", ok: true, latencyMs: Math.round(performance.now() - start) };
    } catch (err) {
      return { name: "postgres", ok: false, error: err instanceof Error ? err.message : "failed" };
    }
  };
  app.route("/", healthRoutes({ env, startedAt, probes: [dbProbe] }));
  app.route("/", metaRoutes(env));

  // Better Auth owns everything under /api/auth (sign-up, sign-in, verification, OAuth callbacks).
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  app.use("*", sessionMiddleware(auth));
  app.route("/", meRoutes(db, notifier));
  app.route("/", unsubscribeRoutes(db));
  const claimEvents = new ClaimEvents();
  app.route("/", groupRoutes(db, env, claimEvents));
  app.route("/", expenseRoutes(db, notifier, fx));
  app.route("/", commentRoutes(db, notifier));
  app.route("/", fxRoutes(db, fx));
  app.route("/", recurringRoutes(db, recurring));
  app.route("/", householdRoutes(db));
  app.route("/", pantryRoutes(db, notifier));
  app.route("/", reportRoutes(db));
  app.route("/", assistantRoutes(db, assistant, env.ASSISTANT_DAILY_LIMIT, logger));
  app.route("/", searchRoutes(db));
  app.route("/", insightRoutes(db));
  app.route("/", inviteRoutes(db));
  app.route("/", activityRoutes(db));
  app.route("/", receiptRoutes(db, storage, jobs, env, claimEvents));
  app.route("/", claimRoutes(db, env, claimEvents));

  app.get(
    "/openapi.json",
    openAPIRouteHandler(app, {
      documentation: {
        info: {
          title: "BillSplit API",
          version: env.APP_VERSION,
          description: "Split bills with friends and roommates.",
        },
        servers: [{ url: "/", description: "Current host" }],
      },
    }),
  );
  app.get("/docs", Scalar({ url: "/openapi.json", theme: "kepler" }));

  app.notFound((c) => c.json({ error: "not_found", requestId: c.get("requestId") }, 404));
  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(
        { error: err.message, requestId: c.get("requestId"), details: err.details },
        err.status,
      );
    }
    if (err instanceof HTTPException) {
      return c.json({ error: err.message, requestId: c.get("requestId") }, err.status);
    }
    logger.error({ err, requestId: c.get("requestId") }, "unhandled error");
    errorTracker.captureException(err, {
      requestId: c.get("requestId"),
      tags: { route: routePath(c), method: c.req.method },
    });
    return c.json({ error: "internal_error", requestId: c.get("requestId") }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;

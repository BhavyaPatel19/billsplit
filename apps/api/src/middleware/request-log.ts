import { redactPath } from "@billsplit/observability/scrub";
import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import type { Logger } from "../logger.js";

/**
 * One structured line per request: request id, method, path, matched route, status and latency.
 * Never bodies, cookies, headers or query strings; secret tokens in paths (claim links, invites,
 * unsubscribe and reset links) are replaced with `:token`.
 */
export function requestLog(
  logger: Logger,
): MiddlewareHandler<{ Variables: { requestId: string } }> {
  return async (c, next) => {
    const start = performance.now();
    await next();
    const status = c.res.status;
    const line = {
      requestId: c.get("requestId"),
      method: c.req.method,
      path: redactPath(c.req.path),
      route: routePath(c),
      status,
      durationMs: Math.round(performance.now() - start),
    };
    if (status >= 500) logger.warn(line, "request");
    else logger.info(line, "request");
  };
}

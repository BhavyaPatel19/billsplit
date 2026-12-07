import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import type { Db } from "@billsplit/db";
import { FxQuoteQuerySchema, FxQuoteSchema, type FxQuote } from "@billsplit/contracts";
import type { FxRates } from "../fx.js";
import { requireMembership } from "../lib/authorize.js";
import { FIRST_RATE_DAY, fxError } from "../lib/currency.js";
import { badRequest } from "../lib/errors.js";
import { todayUtc } from "../lib/schedule.js";
import { validate } from "../lib/validate.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";

export function fxRoutes(db: Db, fx: FxRates) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/fx", requireSession);

  router.get(
    "/groups/:id/fx",
    describeRoute({
      tags: ["expenses"],
      summary: "The rate an amount in another currency would be converted with",
      description:
        "Previews the conversion the expense form will save: the reference rate for `on` (default today) from `from` into the group's currency. Rates come from the ECB through Frankfurter and are cached per day, so saving the expense afterwards uses the same rate.",
      responses: {
        200: {
          description: "OK",
          content: { "application/json": { schema: resolver(FxQuoteSchema) } },
        },
        422: { description: "No reference rate for that currency" },
        503: { description: "The exchange-rate source is down" },
      },
    }),
    validate("query", FxQuoteQuerySchema),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const { from, on = todayUtc() } = c.req.valid("query");
      if (from === group.currency) throw badRequest(`${from} is already the group's currency`);
      if (on < FIRST_RATE_DAY) throw badRequest(`Rates are only available from ${FIRST_RATE_DAY}`);
      let quote: FxQuote;
      try {
        quote = { from, to: group.currency, ...(await fx.snapshot(from, group.currency, on)) };
      } catch (err) {
        throw fxError(err);
      }
      return c.json(quote, 200);
    },
  );

  return router;
}

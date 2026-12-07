import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { describeRoute, resolver as zodResolver } from "hono-openapi";
import { schema, type Db } from "@billsplit/db";
import { InsightsQuerySchema, InsightsSchema } from "@billsplit/contracts";
import { requireMembership } from "../lib/authorize.js";
import { buildInsights, loadInsightRows } from "../lib/insights.js";
import { ParticipantResolver } from "../lib/ledger.js";
import { todayUtc } from "../lib/schedule.js";
import { validate } from "../lib/validate.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";

export function insightRoutes(db: Db) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/insights", requireSession);

  router.get(
    "/groups/:id/insights",
    describeRoute({
      tags: ["insights"],
      summary: "Monthly totals per person (their share) and per category",
      description:
        "`from` and `to` are months (YYYY-MM), both included. Neither: the current month (UTC); one: that month.",
      responses: {
        200: {
          description: "OK",
          content: { "application/json": { schema: zodResolver(InsightsSchema) } },
        },
      },
    }),
    validate("query", InsightsQuerySchema),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const q = c.req.valid("query");
      // One bound alone means that single month.
      const to = q.to ?? q.from ?? todayUtc().slice(0, 7);
      const from = q.from ?? to;

      const [resolver, rows, people] = await Promise.all([
        ParticipantResolver.forGroup(db, group.id),
        loadInsightRows(db, group.id, from, to),
        db
          .select({ id: schema.participants.id, name: schema.participants.displayName })
          .from(schema.participants)
          .where(
            and(
              eq(schema.participants.groupId, group.id),
              isNull(schema.participants.mergedIntoId),
            ),
          ),
      ]);
      return c.json(
        buildInsights({
          currency: group.currency,
          from,
          to,
          people,
          ...rows,
          resolve: (id) => resolver.resolve(id),
        }),
        200,
      );
    },
  );

  return router;
}

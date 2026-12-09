import { Hono } from "hono";
import { describeRoute, resolver as zodResolver } from "hono-openapi";
import type { Db } from "@billsplit/db";
import { SearchQuerySchema, SearchResponseSchema } from "@billsplit/contracts";
import { requireMembership } from "../lib/authorize.js";
import { ParticipantResolver } from "../lib/ledger.js";
import { searchGroup } from "../lib/search.js";
import { validate } from "../lib/validate.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";

export function searchRoutes(db: Db) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/search", requireSession);

  router.get(
    "/groups/:id/search",
    describeRoute({
      tags: ["search"],
      summary: "Search the group's expenses and scanned receipts",
      description:
        "Matches descriptions, merchants and item names (every word, as a prefix) and/or a date " +
        "range. Postgres full-text search over generated tsvector columns with GIN indexes.",
      responses: {
        200: {
          description: "OK",
          content: { "application/json": { schema: zodResolver(SearchResponseSchema) } },
        },
      },
    }),
    validate("query", SearchQuerySchema),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const resolver = await ParticipantResolver.forGroup(db, group.id);
      const result = await searchGroup(db, group.id, c.req.valid("query"), (id) =>
        resolver.resolve(id),
      );
      c.header("cache-control", "no-store");
      return c.json(result, 200);
    },
  );

  return router;
}

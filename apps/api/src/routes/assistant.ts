import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { schema, type Db } from "@billsplit/db";
import {
  AskBodySchema,
  AskResponseSchema,
  AssistantStateSchema,
  type AssistantExchange,
} from "@billsplit/contracts";
import type { Logger } from "../logger.js";
import { AssistantUnavailableError, type AssistantProvider } from "../lib/assistant-provider.js";
import { requireMembership } from "../lib/authorize.js";
import { ApiError } from "../lib/errors.js";
import { validate } from "../lib/validate.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";
import { loadGroupReport } from "./report.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY = 10;

const json = (s: Parameters<typeof resolver>[0]) => ({
  "application/json": { schema: resolver(s) },
});

type Row = typeof schema.assistantQuestions.$inferSelect;
const toExchange = (r: Row): AssistantExchange => ({
  id: r.id,
  question: r.question,
  answer: r.answer ?? "",
  createdAt: r.createdAt.toISOString(),
});

/**
 * The group assistant: ask a question about a group in plain words. Each user has a daily
 * limit across all groups; a question only counts once it has been answered.
 */
export function assistantRoutes(
  db: Db,
  assistant: AssistantProvider | null,
  limit: number,
  logger: Logger,
) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/assistant", requireSession);

  const usedToday = async (userId: string, tx: Pick<Db, "select"> = db) => {
    const [row] = await tx
      .select({ used: count() })
      .from(schema.assistantQuestions)
      .where(
        and(
          eq(schema.assistantQuestions.userId, userId),
          gte(schema.assistantQuestions.createdAt, new Date(Date.now() - DAY_MS)),
        ),
      );
    return row?.used ?? 0;
  };

  router.get(
    "/groups/:id/assistant",
    describeRoute({
      tags: ["assistant"],
      summary: "Whether the assistant is on, questions left today, and my recent questions here",
      responses: { 200: { description: "OK", content: json(AssistantStateSchema) } },
    }),
    async (c) => {
      const userId = c.get("session")!.user.id;
      const { group } = await requireMembership(db, userId, c.req.param("id"));
      const [used, history] = await Promise.all([
        usedToday(userId),
        db
          .select()
          .from(schema.assistantQuestions)
          .where(
            and(
              eq(schema.assistantQuestions.groupId, group.id),
              eq(schema.assistantQuestions.userId, userId),
              isNotNull(schema.assistantQuestions.answer),
            ),
          )
          .orderBy(desc(schema.assistantQuestions.createdAt))
          .limit(HISTORY),
      ]);
      return c.json(
        {
          available: assistant !== null,
          limit,
          remainingToday: Math.max(0, limit - used),
          history: history.map(toExchange),
        },
        200,
      );
    },
  );

  router.post(
    "/groups/:id/assistant",
    describeRoute({
      tags: ["assistant"],
      summary: "Ask the assistant a question about this group",
      responses: {
        200: { description: "Answered", content: json(AskResponseSchema) },
        429: { description: "Daily limit reached" },
        503: { description: "The assistant is off or busy" },
      },
    }),
    validate("json", AskBodySchema),
    async (c) => {
      const userId = c.get("session")!.user.id;
      const { group, me } = await requireMembership(db, userId, c.req.param("id"));
      if (!assistant) throw new ApiError(503, "The assistant is not turned on here.");
      const { question } = c.req.valid("json");

      // Take a slot first, under a per-user lock, so two tabs cannot both use the last one.
      const slot = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assistant:${userId}`}))`);
        if ((await usedToday(userId, tx)) >= limit) {
          throw new ApiError(429, `You can ask ${limit} questions a day. Try again tomorrow.`);
        }
        const [row] = await tx
          .insert(schema.assistantQuestions)
          .values({ userId, groupId: group.id, question })
          .returning();
        return row!;
      });

      try {
        const report = await loadGroupReport(db, userId, group.id);
        const result = await assistant.ask({
          report,
          askerId: me.id,
          question,
          today: new Date().toISOString().slice(0, 10),
        });
        const [row] = await db
          .update(schema.assistantQuestions)
          .set({
            answer: result.answer,
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            costMicroUsd: result.costMicroUsd,
          })
          .where(eq(schema.assistantQuestions.id, slot.id))
          .returning();
        logger.info(
          {
            assistant: assistant.name,
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            costMicroUsd: result.costMicroUsd,
          },
          "assistant answered",
        );
        return c.json(
          {
            exchange: toExchange(row!),
            remainingToday: Math.max(0, limit - (await usedToday(userId))),
          },
          200,
        );
      } catch (err) {
        // A failed answer gives the slot back.
        await db.delete(schema.assistantQuestions).where(eq(schema.assistantQuestions.id, slot.id));
        if (err instanceof AssistantUnavailableError) throw new ApiError(503, err.message);
        throw err;
      }
    },
  );

  return router;
}

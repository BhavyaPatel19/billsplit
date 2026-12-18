import { and, asc, count, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { schema, type Db } from "@billsplit/db";
import {
  CommentBodySchema,
  CommentSchema,
  CommentThreadSchema,
  ExclusionRequestBodySchema,
  GroupThreadsResponseSchema,
  WaitingRequestsResponseSchema,
  type ThreadSummary,
  type WaitingRequestsResponse,
  type Comment,
  type ExpenseInput,
} from "@billsplit/contracts";
import { recordActivity } from "../lib/activity.js";
import { requireMembership, type Membership } from "../lib/authorize.js";
import { foreignOf } from "../lib/currency.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { excludeParticipant, OnlyParticipantError } from "../lib/exclude-participant.js";
import { writeVersion } from "../lib/expense-writes.js";
import { isUuid } from "../lib/ids.js";
import { isUniqueViolation, loadExpenses, ParticipantResolver } from "../lib/ledger.js";
import { validate } from "../lib/validate.js";
import type { Notifier } from "../notifications.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";

type Ctx = Context<{ Variables: SessionVariables }>;
type CommentRow = typeof schema.expenseComments.$inferSelect;
type Loaded = NonNullable<Awaited<ReturnType<typeof loadExpenses>>[number]>;

const json = (s: Parameters<typeof resolver>[0]) => ({
  "application/json": { schema: resolver(s) },
});

const OPEN_REQUEST_INDEX = "expense_comments_one_open_request_uidx";

function toComment(row: CommentRow, r: ParticipantResolver): Comment {
  return {
    id: row.id,
    authorId: row.authorParticipantId ? r.resolve(row.authorParticipantId) : null,
    body: row.body,
    kind: row.kind,
    status: row.status,
    resolvedById: row.resolvedByParticipantId ? r.resolve(row.resolvedByParticipantId) : null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The payer, whoever first added the expense, or the group owner may answer a request. */
function canResolve(m: Membership, row: Loaded, r: ParticipantResolver): boolean {
  return (
    m.me.role === "owner" ||
    r.resolve(row.version.payerId) === m.me.id ||
    (row.expense.createdBy !== null && r.resolve(row.expense.createdBy) === m.me.id)
  );
}

/** Everyone the expense touches now, by current identity. */
function peopleOn(row: Loaded, r: ParticipantResolver): Set<string> {
  return new Set(
    [row.version.payerId, ...row.shares.map((s) => s.participantId)].map((id) => r.resolve(id)),
  );
}

/** What `id` owes on the current version, after merges. */
function owedBy(row: Loaded, r: ParticipantResolver, id: string): number {
  return row.shares
    .filter((s) => r.resolve(s.participantId) === id)
    .reduce((sum, s) => sum + s.owedCents, 0);
}

/**
 * The stored request with every participant id re-pointed at who they are now. A friend who
 * joined through their personal link was merged into a new id, and the stored request still
 * names the placeholder.
 */
function resolvedInput(input: ExpenseInput, r: ParticipantResolver): ExpenseInput {
  return {
    ...input,
    payerId: r.resolve(input.payerId),
    items: input.items.map((item) => ({ ...item, split: r.split(item.split) })),
  };
}

export function commentRoutes(db: Db, notifier: Notifier) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/expenses/:expenseId/comments", requireSession);
  router.use("/groups/:id/expenses/:expenseId/exclusion-requests", requireSession);
  router.use("/groups/:id/expenses/:expenseId/exclusion-requests/*", requireSession);
  router.use("/groups/:id/settlements/:settlementId/comments", requireSession);
  router.use("/groups/:id/threads", requireSession);
  router.use("/me/waiting-requests", requireSession);

  const expenseIn = async (groupId: string, expenseId: string) => {
    const [row] = await loadExpenses(db, groupId, expenseId);
    if (!row) throw notFound("Expense not found");
    return row;
  };

  const settlementIn = async (groupId: string, settlementId: string) => {
    if (!isUuid(settlementId)) throw notFound("Payment not found");
    const [row] = await db
      .select()
      .from(schema.settlements)
      .where(
        and(
          eq(schema.settlements.id, settlementId),
          eq(schema.settlements.groupId, groupId),
          isNull(schema.settlements.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw notFound("Payment not found");
    return row;
  };

  const thread = async (where: SQL, r: ParticipantResolver) => {
    const rows = await db
      .select()
      .from(schema.expenseComments)
      .where(where)
      .orderBy(asc(schema.expenseComments.createdAt), asc(schema.expenseComments.id));
    return rows.map((row) => toComment(row, r));
  };

  // ---- expense threads ---------------------------------------------------------------------

  router.get(
    "/groups/:id/expenses/:expenseId/comments",
    describeRoute({
      tags: ["comments"],
      summary: "The thread under an expense, oldest first",
      responses: { 200: { description: "OK", content: json(CommentThreadSchema) } },
    }),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const row = await expenseIn(m.group.id, c.req.param("expenseId"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      return c.json(
        {
          comments: await thread(eq(schema.expenseComments.expenseId, row.expense.id), r),
          canResolve: canResolve(m, row, r),
        },
        200,
      );
    },
  );

  router.post(
    "/groups/:id/expenses/:expenseId/comments",
    describeRoute({
      tags: ["comments"],
      summary: "Comment on an expense",
      responses: { 201: { description: "Created", content: json(CommentSchema) } },
    }),
    validate("json", CommentBodySchema),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const row = await expenseIn(m.group.id, c.req.param("expenseId"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      const created = await db.transaction(async (tx) => {
        const [comment] = await tx
          .insert(schema.expenseComments)
          .values({
            groupId: m.group.id,
            expenseId: row.expense.id,
            authorParticipantId: m.me.id,
            body: c.req.valid("json").body,
          })
          .returning();
        await recordActivity(tx, {
          groupId: m.group.id,
          actorParticipantId: m.me.id,
          subjectId: row.expense.id,
          involved: peopleOn(row, r),
          kind: "comment.posted",
          data: { on: "expense", description: row.version.description },
        });
        return comment!;
      });
      return c.json(toComment(created, r), 201);
    },
  );

  // ---- payment threads ---------------------------------------------------------------------

  router.get(
    "/groups/:id/settlements/:settlementId/comments",
    describeRoute({
      tags: ["comments"],
      summary: "The thread under a payment, oldest first",
      responses: { 200: { description: "OK", content: json(CommentThreadSchema) } },
    }),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const payment = await settlementIn(m.group.id, c.req.param("settlementId"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      return c.json(
        {
          comments: await thread(eq(schema.expenseComments.settlementId, payment.id), r),
          canResolve: false,
        },
        200,
      );
    },
  );

  router.post(
    "/groups/:id/settlements/:settlementId/comments",
    describeRoute({
      tags: ["comments"],
      summary: "Comment on a payment",
      responses: { 201: { description: "Created", content: json(CommentSchema) } },
    }),
    validate("json", CommentBodySchema),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const payment = await settlementIn(m.group.id, c.req.param("settlementId"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      const created = await db.transaction(async (tx) => {
        const [comment] = await tx
          .insert(schema.expenseComments)
          .values({
            groupId: m.group.id,
            settlementId: payment.id,
            authorParticipantId: m.me.id,
            body: c.req.valid("json").body,
          })
          .returning();
        await recordActivity(tx, {
          groupId: m.group.id,
          actorParticipantId: m.me.id,
          subjectId: payment.id,
          involved: [r.resolve(payment.fromId), r.resolve(payment.toId)],
          kind: "comment.posted",
          data: { on: "payment", description: "" },
        });
        return comment!;
      });
      return c.json(toComment(created, r), 201);
    },
  );

  // ---- "leave me out" ----------------------------------------------------------------------

  router.post(
    "/groups/:id/expenses/:expenseId/exclusion-requests",
    describeRoute({
      tags: ["comments"],
      summary: "Ask to be taken off an expense's split",
      description:
        "Only someone with a share can ask. Asking again while a request is open returns that request (200) instead of making another.",
      responses: {
        200: { description: "Already asked", content: json(CommentSchema) },
        201: { description: "Created", content: json(CommentSchema) },
      },
    }),
    validate("json", ExclusionRequestBodySchema),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const row = await expenseIn(m.group.id, c.req.param("expenseId"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      if (owedBy(row, r, m.me.id) <= 0) throw badRequest("You aren't sharing this expense");

      const existing = async () => {
        const [open] = await db
          .select()
          .from(schema.expenseComments)
          .where(
            and(
              eq(schema.expenseComments.expenseId, row.expense.id),
              eq(schema.expenseComments.authorParticipantId, m.me.id),
              eq(schema.expenseComments.kind, "exclusion_request"),
              eq(schema.expenseComments.status, "open"),
            ),
          )
          .limit(1);
        return open;
      };
      const already = await existing();
      if (already) return c.json(toComment(already, r), 200);

      const note = c.req.valid("json").note;
      let result: { comment: CommentRow; activityId: string };
      try {
        result = await db.transaction(async (tx) => {
          const [comment] = await tx
            .insert(schema.expenseComments)
            .values({
              groupId: m.group.id,
              expenseId: row.expense.id,
              authorParticipantId: m.me.id,
              body: note || "Asked to be left out of this one.",
              kind: "exclusion_request",
              status: "open",
            })
            .returning();
          const answerers = [r.resolve(row.version.payerId)];
          if (row.expense.createdBy) answerers.push(r.resolve(row.expense.createdBy));
          const activityId = await recordActivity(tx, {
            groupId: m.group.id,
            actorParticipantId: m.me.id,
            subjectId: row.expense.id,
            involved: answerers,
            kind: "exclusion.requested",
            data: { description: row.version.description, requesterId: m.me.id },
          });
          return { comment: comment!, activityId };
        });
      } catch (err) {
        // Two taps at once: the other one made the request.
        if (!isUniqueViolation(err, OPEN_REQUEST_INDEX)) throw err;
        const winner = await existing();
        if (!winner) throw err;
        return c.json(toComment(winner, r), 200);
      }
      notifier.activityRecorded(result.activityId);
      return c.json(toComment(result.comment, r), 201);
    },
  );

  const answer = (decision: "approved" | "declined") => async (c: Ctx) => {
    const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id")!);
    const row = await expenseIn(m.group.id, c.req.param("expenseId")!);
    const requestId = c.req.param("requestId")!;
    if (!isUuid(requestId)) throw notFound("Request not found");
    const r = await ParticipantResolver.forGroup(db, m.group.id);
    if (!canResolve(m, row, r)) {
      throw forbidden("Only the payer, whoever added it, or the group owner can answer this");
    }

    const { comment, activityId } = await db.transaction(async (tx) => {
      // Lock the request so two answers at once cannot both go through.
      const [request] = await tx
        .select()
        .from(schema.expenseComments)
        .where(
          and(
            eq(schema.expenseComments.id, requestId),
            eq(schema.expenseComments.expenseId, row.expense.id),
            eq(schema.expenseComments.kind, "exclusion_request"),
          ),
        )
        .for("update");
      if (!request) throw notFound("Request not found");
      if (request.status !== "open") throw conflict(`This request was already ${request.status}`);
      if (!request.authorParticipantId) throw conflict("They have left the group");
      const requesterId = r.resolve(request.authorParticipantId);

      let involved = new Set([requesterId]);
      if (decision === "approved") {
        // Re-read the current version under a lock: an edit may have landed since.
        const [current] = await tx
          .select({ version: schema.expenseVersions })
          .from(schema.expenses)
          .innerJoin(
            schema.expenseVersions,
            eq(schema.expenseVersions.id, schema.expenses.currentVersionId),
          )
          .where(and(eq(schema.expenses.id, row.expense.id), isNull(schema.expenses.deletedAt)))
          .for("update", { of: schema.expenses });
        if (!current) throw notFound("Expense not found");
        let body: ExpenseInput;
        try {
          body = excludeParticipant(
            resolvedInput(current.version.input as ExpenseInput, r),
            requesterId,
          );
        } catch (err) {
          if (err instanceof OnlyParticipantError) {
            throw conflict(
              `Nobody else is on "${err.itemName}", so they can't be taken off it. Edit the expense instead.`,
            );
          }
          throw err;
        }
        const written = await writeVersion(tx, {
          expenseId: row.expense.id,
          version: current.version.version + 1,
          body,
          currency: current.version.currency,
          foreign: foreignOf(current.version),
          actorId: m.me.id,
          active: r.active,
        });
        involved = new Set([...involved, ...peopleOn(row, r), ...written.involved]);
      }

      const [updated] = await tx
        .update(schema.expenseComments)
        .set({ status: decision, resolvedByParticipantId: m.me.id, resolvedAt: sql`now()` })
        .where(eq(schema.expenseComments.id, requestId))
        .returning();
      const activityId = await recordActivity(tx, {
        groupId: m.group.id,
        actorParticipantId: m.me.id,
        subjectId: row.expense.id,
        involved,
        kind: decision === "approved" ? "exclusion.approved" : "exclusion.declined",
        data: { description: row.version.description, requesterId },
      });
      return { comment: updated!, activityId };
    });
    notifier.activityRecorded(activityId);
    return c.json(toComment(comment, r), 200);
  };

  router.post(
    "/groups/:id/expenses/:expenseId/exclusion-requests/:requestId/approve",
    describeRoute({
      tags: ["comments"],
      summary: "Take the person off the split",
      description:
        "Writes a new expense version without them; their share of each item goes to the others on it. 409 if the request was already answered or they are the only one on an item.",
      responses: { 200: { description: "OK", content: json(CommentSchema) } },
    }),
    answer("approved"),
  );

  router.post(
    "/groups/:id/expenses/:expenseId/exclusion-requests/:requestId/decline",
    describeRoute({
      tags: ["comments"],
      summary: "Keep the person on the split",
      responses: { 200: { description: "OK", content: json(CommentSchema) } },
    }),
    answer("declined"),
  );

  router.delete(
    "/groups/:id/expenses/:expenseId/exclusion-requests/:requestId",
    describeRoute({
      tags: ["comments"],
      summary: "Withdraw your own open request",
      description: "Only the person who asked, and only while it is open (409 once answered).",
      responses: { 204: { description: "Withdrawn" } },
    }),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const row = await expenseIn(m.group.id, c.req.param("expenseId"));
      const requestId = c.req.param("requestId");
      if (!isUuid(requestId)) throw notFound("Request not found");
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      await db.transaction(async (tx) => {
        const [request] = await tx
          .select()
          .from(schema.expenseComments)
          .where(
            and(
              eq(schema.expenseComments.id, requestId),
              eq(schema.expenseComments.expenseId, row.expense.id),
              eq(schema.expenseComments.kind, "exclusion_request"),
            ),
          )
          .for("update");
        if (!request) throw notFound("Request not found");
        if (!request.authorParticipantId || r.resolve(request.authorParticipantId) !== m.me.id) {
          throw forbidden("Only the person who asked can withdraw it");
        }
        if (request.status !== "open") throw conflict(`This request was already ${request.status}`);
        await tx.delete(schema.expenseComments).where(eq(schema.expenseComments.id, requestId));
      });
      return c.body(null, 204);
    },
  );

  // ---- summaries for lists -----------------------------------------------------------------

  router.get(
    "/groups/:id/threads",
    describeRoute({
      tags: ["comments"],
      summary: "Comment counts and open requests per expense, for list rows",
      responses: { 200: { description: "OK", content: json(GroupThreadsResponseSchema) } },
    }),
    async (c) => {
      const m = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const r = await ParticipantResolver.forGroup(db, m.group.id);
      const t = schema.expenseComments;
      const counts = await db
        .select({ expenseId: t.expenseId, n: count() })
        .from(t)
        .where(and(eq(t.groupId, m.group.id), isNotNull(t.expenseId), eq(t.kind, "comment")))
        .groupBy(t.expenseId);
      const open = await db
        .select({ expenseId: t.expenseId, authorId: t.authorParticipantId })
        .from(t)
        .where(
          and(eq(t.groupId, m.group.id), eq(t.kind, "exclusion_request"), eq(t.status, "open")),
        );
      const threads: Record<string, ThreadSummary> = {};
      const of = (id: string) => (threads[id] ??= { commentCount: 0, openRequests: [] });
      for (const row of counts) if (row.expenseId) of(row.expenseId).commentCount = row.n;
      for (const row of open) {
        if (row.expenseId && row.authorId)
          of(row.expenseId).openRequests.push(r.resolve(row.authorId));
      }
      return c.json({ threads }, 200);
    },
  );

  router.get(
    "/me/waiting-requests",
    describeRoute({
      tags: ["comments"],
      summary: "Open leave-me-out requests you can answer, across your groups",
      responses: { 200: { description: "OK", content: json(WaitingRequestsResponseSchema) } },
    }),
    async (c) => {
      const userId = c.get("session")!.user.id;
      const mine = await db
        .select({ participant: schema.participants, group: schema.groups })
        .from(schema.participants)
        .innerJoin(schema.groups, eq(schema.groups.id, schema.participants.groupId))
        .where(
          and(
            eq(schema.participants.userId, userId),
            isNull(schema.participants.mergedIntoId),
            isNull(schema.groups.deletedAt),
          ),
        );
      if (mine.length === 0) return c.json({ requests: [] }, 200);
      const t = schema.expenseComments;
      const open = await db
        .select({
          request: t,
          expense: schema.expenses,
          version: schema.expenseVersions,
        })
        .from(t)
        .innerJoin(schema.expenses, eq(schema.expenses.id, t.expenseId))
        .innerJoin(
          schema.expenseVersions,
          eq(schema.expenseVersions.id, schema.expenses.currentVersionId),
        )
        .where(
          and(
            inArray(
              t.groupId,
              mine.map((m) => m.group.id),
            ),
            eq(t.kind, "exclusion_request"),
            eq(t.status, "open"),
            isNull(schema.expenses.deletedAt),
          ),
        )
        .orderBy(asc(t.createdAt));

      const resolvers = new Map<string, ParticipantResolver>();
      const requests: WaitingRequestsResponse["requests"] = [];
      for (const row of open) {
        const m = mine.find((x) => x.group.id === row.request.groupId)!;
        let r = resolvers.get(m.group.id);
        if (!r) {
          r = await ParticipantResolver.forGroup(db, m.group.id);
          resolvers.set(m.group.id, r);
        }
        const me = m.participant.id;
        const mayAnswer =
          m.participant.role === "owner" ||
          r.resolve(row.version.payerId) === me ||
          (row.expense.createdBy !== null && r.resolve(row.expense.createdBy) === me);
        const requester = row.request.authorParticipantId
          ? r.resolve(row.request.authorParticipantId)
          : null;
        if (!mayAnswer || !requester || requester === me) continue;
        const [person] = await db
          .select({ name: schema.participants.displayName })
          .from(schema.participants)
          .where(eq(schema.participants.id, requester))
          .limit(1);
        requests.push({
          id: row.request.id,
          groupId: m.group.id,
          groupName: m.group.name,
          expenseId: row.expense.id,
          description: row.version.description,
          requesterName: person?.name ?? "Someone",
          createdAt: row.request.createdAt.toISOString(),
        });
      }
      return c.json({ requests }, 200);
    },
  );

  return router;
}

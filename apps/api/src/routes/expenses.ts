import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { schema, type Db } from "@billsplit/db";
import {
  BalancesResponseSchema,
  CreateSettlementBodySchema,
  ExpenseBodySchema,
  ExpenseDetailSchema,
  ExpenseListResponseSchema,
  SettlementListResponseSchema,
  SettlementSchema,
  type Settlement,
} from "@billsplit/contracts";
import { cents, convertCents, currencyDigits, SplitError } from "@billsplit/split-engine";
import { recordActivity } from "../lib/activity.js";
import { foreignOf, fxColumns, originalAndFx, resolveCurrency } from "../lib/currency.js";
import { writeVersion } from "../lib/expense-writes.js";
import type { FxRates } from "../fx.js";
import type { Notifier } from "../notifications.js";
import { requireMembership } from "../lib/authorize.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { isUuid } from "../lib/ids.js";
import {
  groupBalances,
  isUniqueViolation,
  loadExpenses,
  ParticipantResolver,
  toDetail,
  toSummary,
} from "../lib/ledger.js";
import { todayUtc } from "../lib/schedule.js";
import { validate } from "../lib/validate.js";
import { requireSession, type SessionVariables } from "../middleware/session.js";

type Ctx = Context<{ Variables: SessionVariables }>;

const json = (s: Parameters<typeof resolver>[0]) => ({
  "application/json": { schema: resolver(s) },
});

/** Optional Idempotency-Key header: a retried create with the same key returns the original. */
function idempotencyKey(c: Ctx): string | null {
  const key = c.req.header("idempotency-key")?.trim();
  if (!key) return null;
  if (key.length > 100) throw badRequest("Idempotency-Key must be at most 100 characters");
  return key;
}

export function expenseRoutes(db: Db, notifier: Notifier, fx: FxRates) {
  const router = new Hono<{ Variables: SessionVariables }>();
  router.use("/groups/:id/expenses", requireSession);
  router.use("/groups/:id/expenses/*", requireSession);
  router.use("/groups/:id/balances", requireSession);
  router.use("/groups/:id/settlements", requireSession);
  router.use("/groups/:id/settlements/*", requireSession);

  const detail = async (groupId: string, expenseId: string) => {
    const [row] = await loadExpenses(db, groupId, expenseId);
    if (!row) throw notFound("Expense not found");
    const resolver = await ParticipantResolver.forGroup(db, groupId);
    return toDetail(row.expense, row.version, row.shares, resolver);
  };

  // ---- expenses ----------------------------------------------------------------------------

  router.get(
    "/groups/:id/expenses",
    describeRoute({
      tags: ["expenses"],
      summary: "Expenses in a group, newest first",
      responses: { 200: { description: "OK", content: json(ExpenseListResponseSchema) } },
    }),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const [rows, resolver] = await Promise.all([
        loadExpenses(db, group.id),
        ParticipantResolver.forGroup(db, group.id),
      ]);
      return c.json(
        { expenses: rows.map((r) => toSummary(r.expense, r.version, r.shares, resolver)) },
        200,
      );
    },
  );

  router.post(
    "/groups/:id/expenses",
    describeRoute({
      tags: ["expenses"],
      summary: "Add an expense",
      description:
        "Items carry their own split (equal, exact, percent such as a 10% bite, or shares). Tax, tip, fees and discounts are allocated proportionally to what each person had unless stated otherwise. Amounts may be in another currency (`currency`): the bill is split in that currency, then its total is converted once into the group's currency with the reference rate for `spentOn` (or `fxRate` if given) and shared out in proportion, so the shares still add up exactly. The rate is stored with the expense and never changes. Send an Idempotency-Key header to make retries safe.",
      responses: {
        201: { description: "Created", content: json(ExpenseDetailSchema) },
        200: { description: "Replay of an earlier request with the same Idempotency-Key" },
        400: { description: "Invalid split" },
        422: { description: "No reference rate for that currency; send `fxRate`" },
        503: { description: "The exchange-rate source is down; retry or send `fxRate`" },
      },
    }),
    validate("json", ExpenseBodySchema),
    async (c) => {
      const { group, me } = await requireMembership(
        db,
        c.get("session")!.user.id,
        c.req.param("id"),
      );
      const { currency, fxRate, ...body } = c.req.valid("json");
      const key = idempotencyKey(c);

      const replay = async () => {
        if (!key) return null;
        const [existing] = await db
          .select({ id: schema.expenses.id })
          .from(schema.expenses)
          .where(
            and(eq(schema.expenses.groupId, group.id), eq(schema.expenses.idempotencyKey, key)),
          )
          .limit(1);
        return existing ? c.json(await detail(group.id, existing.id), 200) : null;
      };

      const earlier = await replay();
      if (earlier) return earlier;

      const resolver = await ParticipantResolver.forGroup(db, group.id);
      const foreign = await resolveCurrency(fx, {
        groupCurrency: group.currency,
        currency: currency ?? group.currency,
        fxRate,
        day: body.spentOn ?? todayUtc(),
      });
      try {
        const { expenseId, activityId } = await db.transaction(async (tx) => {
          const [expense] = await tx
            .insert(schema.expenses)
            .values({ groupId: group.id, createdBy: me.id, idempotencyKey: key })
            .returning({ id: schema.expenses.id });
          const written = await writeVersion(tx, {
            expenseId: expense!.id,
            version: 1,
            body,
            currency: group.currency,
            foreign,
            actorId: me.id,
            active: resolver.active,
          });
          const activityId = await recordActivity(tx, {
            groupId: group.id,
            actorParticipantId: me.id,
            subjectId: expense!.id,
            involved: written.involved,
            kind: "expense.added",
            data: written.facts,
          });
          return { expenseId: expense!.id, activityId };
        });
        notifier.activityRecorded(activityId);
        return c.json(await detail(group.id, expenseId), 201);
      } catch (err) {
        if (isUniqueViolation(err, "expenses_group_idempotency_uidx")) {
          const raced = await replay();
          if (raced) return raced;
        }
        throw err;
      }
    },
  );

  router.get(
    "/groups/:id/expenses/:expenseId",
    describeRoute({
      tags: ["expenses"],
      summary: "One expense with its per-item breakdown",
      responses: {
        200: { description: "OK", content: json(ExpenseDetailSchema) },
        404: { description: "Not found" },
      },
    }),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      return c.json(await detail(group.id, c.req.param("expenseId")), 200);
    },
  );

  router.put(
    "/groups/:id/expenses/:expenseId",
    describeRoute({
      tags: ["expenses"],
      summary: "Edit an expense (creates a new version)",
      description:
        "Without `currency` the amounts stay in the expense's current currency. If that is unchanged and no `fxRate` is sent, the new version keeps the earlier version's rate, so an edit never moves balances because market rates moved.",
      responses: { 200: { description: "OK", content: json(ExpenseDetailSchema) } },
    }),
    validate("json", ExpenseBodySchema),
    async (c) => {
      const { group, me } = await requireMembership(
        db,
        c.get("session")!.user.id,
        c.req.param("id"),
      );
      const [current] = await loadExpenses(db, group.id, c.req.param("expenseId"));
      if (!current) throw notFound("Expense not found");
      const resolver = await ParticipantResolver.forGroup(db, group.id);
      const { currency, fxRate, ...body } = c.req.valid("json");
      const previous = foreignOf(current.version);
      const foreign = await resolveCurrency(fx, {
        groupCurrency: current.version.currency,
        currency: currency ?? previous?.currency ?? current.version.currency,
        fxRate,
        day: body.spentOn ?? todayUtc(),
        previous,
      });
      const activityId = await db.transaction(async (tx) => {
        const written = await writeVersion(tx, {
          expenseId: current.expense.id,
          version: current.version.version + 1,
          body,
          currency: current.version.currency,
          foreign,
          actorId: me.id,
          active: resolver.active,
        });
        // Everyone on either version hears about it: someone taken off the bill cares too.
        return recordActivity(tx, {
          groupId: group.id,
          actorParticipantId: me.id,
          subjectId: current.expense.id,
          involved: [
            ...written.involved,
            current.version.payerId,
            ...current.shares.map((s) => s.participantId),
          ],
          kind: "expense.edited",
          data: written.facts,
        });
      });
      notifier.activityRecorded(activityId);
      return c.json(await detail(group.id, current.expense.id), 200);
    },
  );

  router.delete(
    "/groups/:id/expenses/:expenseId",
    describeRoute({
      tags: ["expenses"],
      summary: "Delete an expense",
      responses: { 204: { description: "Deleted" } },
    }),
    async (c) => {
      const { group, me } = await requireMembership(
        db,
        c.get("session")!.user.id,
        c.req.param("id"),
      );
      const [current] = await loadExpenses(db, group.id, c.req.param("expenseId"));
      if (!current) throw notFound("Expense not found");
      await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.expenses)
          .set({ deletedAt: new Date() })
          .where(and(eq(schema.expenses.id, current.expense.id), isNull(schema.expenses.deletedAt)))
          .returning({ id: schema.expenses.id });
        // Someone else deleted it a moment ago; theirs is the entry in the feed.
        if (!row) throw notFound("Expense not found");
        await recordActivity(tx, {
          groupId: group.id,
          actorParticipantId: me.id,
          subjectId: current.expense.id,
          involved: [current.version.payerId, ...current.shares.map((s) => s.participantId)],
          kind: "expense.deleted",
          data: {
            description: current.version.description,
            totalCents: current.version.totalCents,
            currency: current.version.currency,
            payerId: current.version.payerId,
          },
        });
      });
      return c.body(null, 204);
    },
  );

  // ---- balances ----------------------------------------------------------------------------

  router.get(
    "/groups/:id/balances",
    describeRoute({
      tags: ["balances"],
      summary: "Who owes whom",
      description: "Net balance per person and the fewest payments that settle the group.",
      responses: { 200: { description: "OK", content: json(BalancesResponseSchema) } },
    }),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const resolver = await ParticipantResolver.forGroup(db, group.id);
      return c.json(await groupBalances(db, group.id, group.currency, resolver), 200);
    },
  );

  // ---- settlements -------------------------------------------------------------------------

  const toSettlement = (
    s: typeof schema.settlements.$inferSelect,
    r: ParticipantResolver,
  ): Settlement => ({
    id: s.id,
    fromId: r.resolve(s.fromId),
    toId: r.resolve(s.toId),
    amountCents: s.amountCents,
    currency: s.currency,
    ...originalAndFx(s, s.originalAmountCents),
    note: s.note,
    createdAt: s.createdAt.toISOString(),
  });

  router.get(
    "/groups/:id/settlements",
    describeRoute({
      tags: ["settlements"],
      summary: "Recorded payments",
      responses: { 200: { description: "OK", content: json(SettlementListResponseSchema) } },
    }),
    async (c) => {
      const { group } = await requireMembership(db, c.get("session")!.user.id, c.req.param("id"));
      const [rows, resolver] = await Promise.all([
        db
          .select()
          .from(schema.settlements)
          .where(
            and(eq(schema.settlements.groupId, group.id), isNull(schema.settlements.deletedAt)),
          )
          .orderBy(desc(schema.settlements.createdAt))
          .limit(500),
        ParticipantResolver.forGroup(db, group.id),
      ]);
      return c.json({ settlements: rows.map((s) => toSettlement(s, resolver)) }, 200);
    },
  );

  router.post(
    "/groups/:id/settlements",
    describeRoute({
      tags: ["settlements"],
      summary: "Record a payment",
      description:
        "Money moves outside BillSplit (Venmo, Zelle, cash); this records it. A payment in another currency (`currency`) is converted into the group's currency with today's reference rate (or `fxRate`), and the rate is stored with it. Send an Idempotency-Key header to make retries safe.",
      responses: {
        201: { description: "Recorded", content: json(SettlementSchema) },
        422: { description: "No reference rate for that currency; send `fxRate`" },
        503: { description: "The exchange-rate source is down; retry or send `fxRate`" },
      },
    }),
    validate("json", CreateSettlementBodySchema),
    async (c) => {
      const { group, me } = await requireMembership(
        db,
        c.get("session")!.user.id,
        c.req.param("id"),
      );
      const body = c.req.valid("json");
      const key = idempotencyKey(c);
      const resolver = await ParticipantResolver.forGroup(db, group.id);
      for (const id of [body.fromId, body.toId]) {
        if (!resolver.active.has(id)) throw badRequest("Both people must be in the group");
      }

      const replay = async () => {
        if (!key) return null;
        const [existing] = await db
          .select()
          .from(schema.settlements)
          .where(
            and(
              eq(schema.settlements.groupId, group.id),
              eq(schema.settlements.idempotencyKey, key),
            ),
          )
          .limit(1);
        return existing ? c.json(toSettlement(existing, resolver), 200) : null;
      };
      const earlier = await replay();
      if (earlier) return earlier;

      const foreign = await resolveCurrency(fx, {
        groupCurrency: group.currency,
        currency: body.currency ?? group.currency,
        fxRate: body.fxRate,
        day: todayUtc(),
      });
      let amountCents = body.amountCents;
      if (foreign) {
        try {
          amountCents = convertCents(
            cents(body.amountCents),
            foreign.snapshot.rate,
            currencyDigits(foreign.currency),
            currencyDigits(group.currency),
          );
        } catch (err) {
          if (err instanceof SplitError) throw badRequest(err.message, { code: err.code });
          throw err;
        }
        if (amountCents <= 0)
          throw badRequest(`That is less than the smallest amount in ${group.currency}`);
      }

      try {
        const { row, activityId } = await db.transaction(async (tx) => {
          const [inserted] = await tx
            .insert(schema.settlements)
            .values({
              groupId: group.id,
              fromId: body.fromId,
              toId: body.toId,
              amountCents,
              currency: group.currency,
              originalAmountCents: foreign ? body.amountCents : null,
              ...fxColumns(foreign),
              note: body.note ?? null,
              createdBy: me.id,
              idempotencyKey: key,
            })
            .returning();
          const activityId = await recordActivity(tx, {
            groupId: group.id,
            actorParticipantId: me.id,
            subjectId: inserted!.id,
            involved: [body.fromId, body.toId],
            kind: "payment.recorded",
            data: {
              fromId: body.fromId,
              toId: body.toId,
              amountCents,
              currency: group.currency,
            },
          });
          return { row: inserted!, activityId };
        });
        notifier.activityRecorded(activityId);
        return c.json(toSettlement(row, resolver), 201);
      } catch (err) {
        if (isUniqueViolation(err, "settlements_group_idempotency_uidx")) {
          const raced = await replay();
          if (raced) return raced;
        }
        throw err;
      }
    },
  );

  router.delete(
    "/groups/:id/settlements/:settlementId",
    describeRoute({
      tags: ["settlements"],
      summary: "Undo a recorded payment (whoever recorded it, or the owner)",
      responses: { 204: { description: "Removed" } },
    }),
    async (c) => {
      const { group, me } = await requireMembership(
        db,
        c.get("session")!.user.id,
        c.req.param("id"),
      );
      if (!isUuid(c.req.param("settlementId"))) throw notFound("Payment not found");
      const [row] = await db
        .select()
        .from(schema.settlements)
        .where(
          and(
            eq(schema.settlements.id, c.req.param("settlementId")),
            eq(schema.settlements.groupId, group.id),
            isNull(schema.settlements.deletedAt),
          ),
        )
        .limit(1);
      if (!row) throw notFound("Payment not found");
      if (row.createdBy !== me.id && me.role !== "owner")
        throw forbidden("Only whoever recorded it can undo it");
      await db.transaction(async (tx) => {
        const [removed] = await tx
          .update(schema.settlements)
          .set({ deletedAt: new Date() })
          .where(and(eq(schema.settlements.id, row.id), isNull(schema.settlements.deletedAt)))
          .returning({ id: schema.settlements.id });
        if (!removed) throw notFound("Payment not found");
        await recordActivity(tx, {
          groupId: group.id,
          actorParticipantId: me.id,
          subjectId: row.id,
          involved: [row.fromId, row.toId],
          kind: "payment.removed",
          data: {
            fromId: row.fromId,
            toId: row.toId,
            amountCents: row.amountCents,
            currency: row.currency,
          },
        });
      });
      return c.body(null, 204);
    },
  );

  return router;
}

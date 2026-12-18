import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AcceptInviteResponseSchema,
  ActivityListResponseSchema,
  BalancesResponseSchema,
  CommentSchema,
  CommentThreadSchema,
  ExpenseDetailSchema,
  GroupDetailSchema,
  GroupThreadsResponseSchema,
  InviteSchema,
  ParticipantSchema,
  SettlementSchema,
  WaitingRequestsResponseSchema,
  type ExpenseInput,
} from "@billsplit/contracts";
import type { Email } from "../src/email.js";
import { request, signUpVerified, startTestContext, type TestContext } from "./helpers.js";

let ctx: TestContext;
let ana = ""; // owner, pays
let bo = "";
let cy = "";
let dee = ""; // a member who is on nothing
let outsider = "";
let groupId = "";
let A = "";
let B = "";
let C = "";
let D = "";

const api = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  request(ctx.app, path, init);

let seen = 0;
async function newMail(): Promise<Email[]> {
  await ctx.notifier.idle();
  const fresh = ctx.mailer.sent.slice(seen);
  seen = ctx.mailer.sent.length;
  return fresh;
}

async function join(cookie: string): Promise<string> {
  const invite = InviteSchema.parse(
    await (await api(`/api/groups/${groupId}/invites`, { cookie: ana, body: {} })).json(),
  );
  return AcceptInviteResponseSchema.parse(
    await (await api(`/api/invites/${invite.code}/accept`, { cookie, body: {} })).json(),
  ).participantId;
}

const equal = (description: string, people: string[], amountCents: number): ExpenseInput => ({
  description,
  payerId: A,
  spentOn: "2026-12-17",
  items: [
    {
      name: description,
      amountCents,
      quantity: 1,
      split: { kind: "equal", participantIds: people },
    },
  ],
  adjustments: [],
});

async function addExpense(input: ExpenseInput, cookie = ana) {
  const res = await api(`/api/groups/${groupId}/expenses`, { cookie, body: input });
  expect(res.status).toBe(201);
  return ExpenseDetailSchema.parse(await res.json());
}

async function detail(expenseId: string) {
  return ExpenseDetailSchema.parse(
    await (await api(`/api/groups/${groupId}/expenses/${expenseId}`, { cookie: ana })).json(),
  );
}

const owed = (e: { shares: { participantId: string; owedCents: number }[] }) =>
  Object.fromEntries(
    e.shares.filter((s) => s.owedCents > 0).map((s) => [s.participantId, s.owedCents]),
  );

const ask = (expenseId: string, cookie: string, note?: string) =>
  api(`/api/groups/${groupId}/expenses/${expenseId}/exclusion-requests`, {
    cookie,
    body: note ? { note } : {},
  });

const answer = (expenseId: string, requestId: string, verb: "approve" | "decline", cookie = ana) =>
  api(`/api/groups/${groupId}/expenses/${expenseId}/exclusion-requests/${requestId}/${verb}`, {
    cookie,
    body: {},
  });

beforeAll(async () => {
  ctx = await startTestContext();
  [ana, bo, cy, dee, outsider] = await Promise.all([
    signUpVerified(ctx, "Ana", "ana@example.com"),
    signUpVerified(ctx, "Bo", "bo@example.com"),
    signUpVerified(ctx, "Cy", "cy@example.com"),
    signUpVerified(ctx, "Dee", "dee@example.com"),
    signUpVerified(ctx, "Out", "out@example.com"),
  ]);
  const group = GroupDetailSchema.parse(
    await (await api("/api/groups", { cookie: ana, body: { name: "Lorenzo" } })).json(),
  );
  groupId = group.id;
  A = group.myParticipantId;
  B = await join(bo);
  C = await join(cy);
  D = await join(dee);
  await newMail();
});

afterAll(async () => {
  await ctx?.stop();
});

describe("comments", () => {
  it("keeps a thread under an expense, oldest first, for members only", async () => {
    const e = await addExpense(equal("Pizza", [A, B], 2000));
    await newMail(); // "Ana added Pizza"
    for (const [cookie, body] of [
      [bo, "Was this the large one?"],
      [ana, "Yes, with extra cheese"],
    ] as const) {
      const res = await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, {
        cookie,
        body: { body },
      });
      expect(res.status).toBe(201);
    }
    const thread = CommentThreadSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, { cookie: bo })).json(),
    );
    expect(thread.comments.map((c) => [c.authorId, c.body, c.kind])).toEqual([
      [B, "Was this the large one?", "comment"],
      [A, "Yes, with extra cheese", "comment"],
    ]);
    expect(thread.canResolve).toBe(false);

    const outside = await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, {
      cookie: outsider,
    });
    expect(outside.status).toBe(404);
    const empty = await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, {
      cookie: bo,
      body: { body: "   " },
    });
    expect(empty.status).toBe(400);
    // Comments only show in the feed; nobody gets an email for one.
    expect(await newMail()).toEqual([]);
  });

  it("keeps a thread under a payment too", async () => {
    const pay = SettlementSchema.parse(
      await (
        await api(`/api/groups/${groupId}/settlements`, {
          cookie: bo,
          body: { fromId: B, toId: A, amountCents: 500 },
        })
      ).json(),
    );
    const res = await api(`/api/groups/${groupId}/settlements/${pay.id}/comments`, {
      cookie: ana,
      body: { body: "Got it, thanks" },
    });
    expect(res.status).toBe(201);
    const thread = CommentThreadSchema.parse(
      await (
        await api(`/api/groups/${groupId}/settlements/${pay.id}/comments`, { cookie: bo })
      ).json(),
    );
    expect(thread.comments.map((c) => c.body)).toEqual(["Got it, thanks"]);
    await newMail();
  });
});

describe("leave me out", () => {
  it("takes the person off, spreads their share, and writes a new version", async () => {
    const e = await addExpense(equal("Olive oil Target", [A, B, C], 2378));
    expect(owed(e)).toEqual({ [A]: 793, [B]: 793, [C]: 792 });
    await newMail();

    const res = await ask(e.id, cy, "I didn't use any of it");
    expect(res.status).toBe(201);
    const req = CommentSchema.parse(await res.json());
    expect(req).toMatchObject({ kind: "exclusion_request", status: "open", authorId: C });
    expect(req.body).toBe("I didn't use any of it");

    // The payer hears about it, with a link to the expense.
    const asked = await newMail();
    expect(asked.map((m) => m.to)).toEqual(["ana@example.com"]);
    expect(asked[0]!.text).toContain('Cy asked to be left out of "Olive oil Target"');
    expect(asked[0]!.text).toContain(`/expenses/${e.id}`);

    const ok = await answer(e.id, req.id, "approve");
    expect(ok.status).toBe(200);
    expect(CommentSchema.parse(await ok.json())).toMatchObject({
      status: "approved",
      resolvedById: A,
    });

    const after = await detail(e.id);
    expect(after.version).toBe(e.version + 1);
    expect(after.totalCents).toBe(2378);
    expect(owed(after)).toEqual({ [A]: 1189, [B]: 1189 });

    const mail = await newMail();
    const to = (addr: string) => mail.find((m) => m.to === addr)!;
    expect(to("cy@example.com").text).toContain('Ana took you off "Olive oil Target"');
    expect(to("bo@example.com").text).toContain("Your share is now $11.89");
    expect(mail.find((m) => m.to === "ana@example.com")).toBeUndefined();

    const feed = ActivityListResponseSchema.parse(
      await (await api(`/api/groups/${groupId}/activity`, { cookie: cy })).json(),
    );
    expect(feed.activities.slice(0, 2).map((a) => a.kind)).toEqual([
      "exclusion.approved",
      "exclusion.requested",
    ]);
  });

  it("moves balances with the new split", async () => {
    const before = BalancesResponseSchema.parse(
      await (await api(`/api/groups/${groupId}/balances`, { cookie: ana })).json(),
    );
    const netBefore = Object.fromEntries(before.balances.map((b) => [b.participantId, b.netCents]));
    const e = await addExpense(equal("Swiffer", [A, B, C], 900));
    const req = CommentSchema.parse(await (await ask(e.id, bo)).json());
    expect(req.body).toBe("Asked to be left out of this one.");
    await answer(e.id, req.id, "approve");
    const after = BalancesResponseSchema.parse(
      await (await api(`/api/groups/${groupId}/balances`, { cookie: ana })).json(),
    );
    const netAfter = Object.fromEntries(after.balances.map((b) => [b.participantId, b.netCents]));
    expect(netAfter[B]! - netBefore[B]!).toBe(0);
    expect(netAfter[C]! - netBefore[C]!).toBe(-450);
    expect(netAfter[A]! - netBefore[A]!).toBe(450);
    await newMail();
  });

  it("is idempotent while open, and one answer is final", async () => {
    const e = await addExpense(equal("Eggs", [A, B], 600));
    const first = await ask(e.id, bo);
    const again = await ask(e.id, bo);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    const id = CommentSchema.parse(await first.json()).id;
    expect(CommentSchema.parse(await again.json()).id).toBe(id);

    const [x, y] = await Promise.all([answer(e.id, id, "approve"), answer(e.id, id, "decline")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect((await answer(e.id, id, "approve")).status).toBe(409);
    await newMail();
  });

  it("lets only someone with a share ask", async () => {
    const e = await addExpense(equal("Wifi", [A, B], 5000));
    expect((await ask(e.id, dee)).status).toBe(400);
    expect((await ask(e.id, outsider)).status).toBe(404);
    await newMail();
  });

  it("lets only the payer, whoever added it, or the owner answer", async () => {
    // Bo adds it and pays; Cy asks. Dee (just a member) can't answer, Ana (owner) and Bo can.
    const input = { ...equal("Groceries", [B, C, D], 3000), payerId: B };
    const e = await addExpense(input, bo);
    const req = CommentSchema.parse(await (await ask(e.id, cy)).json());

    expect((await answer(e.id, req.id, "approve", dee)).status).toBe(403);
    expect((await answer(e.id, req.id, "approve", outsider)).status).toBe(404);
    const thread = CommentThreadSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, { cookie: bo })).json(),
    );
    expect(thread.canResolve).toBe(true);

    const no = await answer(e.id, req.id, "decline", bo);
    expect(no.status).toBe(200);
    expect((await detail(e.id)).version).toBe(e.version);
    const mail = await newMail();
    expect(mail.filter((m) => m.subject.startsWith("You're still on")).map((m) => m.to)).toEqual([
      "cy@example.com",
    ]);

    // Declined is final for that request, but they can ask again.
    expect((await ask(e.id, cy)).status).toBe(201);
    await newMail();
  });

  it("refuses when they are the only one on an item", async () => {
    const input: ExpenseInput = {
      description: "Costco run",
      payerId: A,
      spentOn: "2026-12-17",
      items: [
        {
          name: "Paper towels",
          amountCents: 2000,
          quantity: 1,
          split: { kind: "equal", participantIds: [A, B] },
        },
        {
          name: "Protein bars",
          amountCents: 1500,
          quantity: 1,
          split: { kind: "equal", participantIds: [B] },
        },
      ],
      adjustments: [],
    };
    const e = await addExpense(input);
    const req = CommentSchema.parse(await (await ask(e.id, bo)).json());
    const res = await answer(e.id, req.id, "approve");
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("Protein bars");
    // Nothing changed, and the request is still open for the payer to handle by hand.
    expect((await detail(e.id)).version).toBe(e.version);
    const thread = CommentThreadSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, { cookie: ana })).json(),
    );
    expect(thread.comments[0]!.status).toBe("open");
    await newMail();
  });

  it("works for a friend who joined after the expense was added (merged placeholder)", async () => {
    const ghost = ParticipantSchema.parse(
      await (
        await api(`/api/groups/${groupId}/participants`, {
          cookie: ana,
          body: { displayName: "Rahul" },
        })
      ).json(),
    ).id;
    const e = await addExpense(equal("Ramen", [A, B, ghost], 1200));
    const merged = await api(`/api/groups/${groupId}/participants/${ghost}/merge`, {
      cookie: ana,
      body: { intoParticipantId: D },
    });
    expect(merged.status).toBe(200);
    // Dee now carries Rahul's share, so Dee can ask, and approving takes the right person off.
    const req = await ask(e.id, dee);
    expect(req.status).toBe(201);
    const ok = await answer(e.id, CommentSchema.parse(await req.json()).id, "approve");
    expect(ok.status).toBe(200);
    expect(owed(await detail(e.id))).toEqual({ [A]: 600, [B]: 600 });
    await newMail();
  });
});

describe("withdrawing", () => {
  it("lets only the asker withdraw, and only while open", async () => {
    const e = await addExpense(equal("Butter", [A, B, C], 450));
    const req = CommentSchema.parse(await (await ask(e.id, bo)).json());
    const path = `/api/groups/${groupId}/expenses/${e.id}/exclusion-requests/${req.id}`;
    expect((await api(path, { method: "DELETE", cookie: cy })).status).toBe(403);
    expect((await api(path, { method: "DELETE", cookie: bo })).status).toBe(204);
    expect((await api(path, { method: "DELETE", cookie: bo })).status).toBe(404);
    const thread = CommentThreadSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, { cookie: bo })).json(),
    );
    expect(thread.comments).toEqual([]);

    // Once answered it stays on the record.
    const again = CommentSchema.parse(await (await ask(e.id, bo)).json());
    await answer(e.id, again.id, "decline");
    const answered = `/api/groups/${groupId}/expenses/${e.id}/exclusion-requests/${again.id}`;
    expect((await api(answered, { method: "DELETE", cookie: bo })).status).toBe(409);
    await newMail();
  });
});

describe("summaries for lists", () => {
  it("counts comments and lists open requests per expense", async () => {
    const e = await addExpense(equal("Bread", [A, B, C], 600));
    await api(`/api/groups/${groupId}/expenses/${e.id}/comments`, {
      cookie: bo,
      body: { body: "Sourdough?" },
    });
    await ask(e.id, cy);
    const res = await api(`/api/groups/${groupId}/threads`, { cookie: dee });
    expect(res.status).toBe(200);
    const { threads } = GroupThreadsResponseSchema.parse(await res.json());
    expect(threads[e.id]).toEqual({ commentCount: 1, openRequests: [C] });
    expect((await api(`/api/groups/${groupId}/threads`, { cookie: outsider })).status).toBe(404);
    await newMail();
  });

  it("tells payers and owners which requests are waiting for them", async () => {
    const waiting = async (cookie: string) =>
      WaitingRequestsResponseSchema.parse(
        await (await api("/api/me/waiting-requests", { cookie })).json(),
      ).requests;

    const forAna = await waiting(ana);
    expect(forAna.some((w) => w.description === "Bread" && w.requesterName === "Cy")).toBe(true);
    expect(forAna.every((w) => w.groupName === "Lorenzo")).toBe(true);
    // Dee pays for nothing and doesn't own the group.
    expect(await waiting(dee)).toEqual([]);
    expect(await waiting(outsider)).toEqual([]);
  });
});

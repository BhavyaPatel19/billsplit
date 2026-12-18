import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AskResponseSchema,
  AssistantStateSchema,
  GroupDetailSchema,
  type ExpenseInput,
} from "@billsplit/contracts";
import { createApp } from "../src/app.js";
import {
  AssistantUnavailableError,
  type AssistantProvider,
} from "../src/lib/assistant-provider.js";
import { request, signUpVerified, startTestContext, type TestContext } from "./helpers.js";

let ctx: TestContext;
let ana = "";
let cy = "";
let groupId = "";

const api = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  request(ctx.app, path, init);
const ask = (question: string, cookie = ana, app = ctx.app) =>
  request(app, `/api/groups/${groupId}/assistant`, { cookie, body: { question } });

beforeAll(async () => {
  ctx = await startTestContext({ ASSISTANT_DAILY_LIMIT: "3" });
  [ana, cy] = await Promise.all([
    signUpVerified(ctx, "Ana", "ana@example.com"),
    signUpVerified(ctx, "Cy", "cy@example.com"),
  ]);
  const group = GroupDetailSchema.parse(
    await (await api("/api/groups", { cookie: ana, body: { name: "Joshua Tree" } })).json(),
  );
  groupId = group.id;
  const gas: ExpenseInput = {
    description: "Gas",
    payerId: group.myParticipantId,
    items: [
      {
        name: "Gas",
        amountCents: 6365,
        quantity: 1,
        split: { kind: "equal", participantIds: [group.myParticipantId] },
      },
    ],
    adjustments: [],
  };
  expect((await api(`/api/groups/${groupId}/expenses`, { cookie: ana, body: gas })).status).toBe(
    201,
  );
});

afterAll(async () => {
  await ctx?.stop();
});

describe("group assistant", () => {
  it("starts with the full daily allowance and no history", async () => {
    const res = await api(`/api/groups/${groupId}/assistant`, { cookie: ana });
    expect(res.status).toBe(200);
    expect(AssistantStateSchema.parse(await res.json())).toEqual({
      available: true,
      limit: 3,
      remainingToday: 3,
      history: [],
    });
  });

  it("answers from the group's own numbers and keeps the exchange", async () => {
    const res = await ask("How much did we spend on gas?");
    expect(res.status).toBe(200);
    const body = AskResponseSchema.parse(await res.json());
    expect(body.exchange.answer).toBe("1 expenses matched, total $63.65.");
    expect(body.remainingToday).toBe(2);

    const state = AssistantStateSchema.parse(
      await (await api(`/api/groups/${groupId}/assistant`, { cookie: ana })).json(),
    );
    expect(state.history.map((h) => h.question)).toEqual(["How much did we spend on gas?"]);
  });

  it("refuses empty questions and outsiders", async () => {
    expect((await ask("   ")).status).toBe(400);
    expect((await ask("What do I owe?", cy)).status).toBe(404);
    expect((await api(`/api/groups/${groupId}/assistant`, { cookie: cy })).status).toBe(404);
  });

  it("gives the slot back when the model fails", async () => {
    const failing: AssistantProvider = {
      name: "claude",
      ask: () => Promise.reject(new AssistantUnavailableError("The assistant is busy.", true)),
    };
    const app = createApp({ ...ctx.deps, assistant: failing });
    const res = await ask("What do I owe?", ana, app);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "The assistant is busy." });
    const state = AssistantStateSchema.parse(
      await (await api(`/api/groups/${groupId}/assistant`, { cookie: ana })).json(),
    );
    expect(state.remainingToday).toBe(2);
  });

  it("stops at the daily limit", async () => {
    expect((await ask("What do I owe?")).status).toBe(200);
    expect((await ask("And Meet?")).status).toBe(200);
    const res = await ask("One more?");
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({
      error: "You can ask 3 questions a day. Try again tomorrow.",
    });
  });

  it("answers 503 when it is turned off", async () => {
    const app = createApp({ ...ctx.deps, assistant: null });
    expect((await ask("Hi", ana, app)).status).toBe(503);
    const state = AssistantStateSchema.parse(
      await (await request(app, `/api/groups/${groupId}/assistant`, { cookie: ana })).json(),
    );
    expect(state.available).toBe(false);
  });
});

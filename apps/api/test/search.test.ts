import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schema } from "@billsplit/db";
import {
  ExpenseDetailSchema,
  GroupDetailSchema,
  InsightsSchema,
  InviteSchema,
  SearchResponseSchema,
  type ExpenseCategory,
  type ExpenseInput,
} from "@billsplit/contracts";
import { request, signUpVerified, startTestContext, type TestContext } from "./helpers.js";

let ctx: TestContext;
let ana = "";
let bo = "";
let cy = "";
let groupId = "";
let otherGroupId = "";
let A = "";
let B = "";
let pizzaId = "";

const api = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  request(ctx.app, path, init);

const expense = (
  description: string,
  spentOn: string,
  items: [string, number][],
  category?: ExpenseCategory,
  payerId = A,
): ExpenseInput => ({
  description,
  spentOn,
  payerId,
  ...(category ? { category } : {}),
  items: items.map(([name, amountCents]) => ({
    name,
    amountCents,
    quantity: 1,
    split: { kind: "equal", participantIds: [A, B] },
  })),
  adjustments: [],
});

const search = async (query: string, cookie = ana, group = groupId) => {
  const res = await api(`/api/groups/${group}/search?${query}`, { cookie });
  expect(res.status).toBe(200);
  return SearchResponseSchema.parse(await res.json());
};

const insights = async (query: string, cookie = ana) => {
  const res = await api(`/api/groups/${groupId}/insights?${query}`, { cookie });
  expect(res.status).toBe(200);
  return InsightsSchema.parse(await res.json());
};

const receiptOcr = (merchant: string, date: string | null, items: string[]) => ({
  merchant,
  date,
  currency: "USD",
  items: items.map((description) => ({
    description,
    quantity: 1,
    unitPriceCents: 500,
    totalPriceCents: 500,
    confidence: "high",
  })),
  subtotalCents: 500 * items.length,
  taxCents: 0,
  tipCents: null,
  feeCents: null,
  discountCents: null,
  totalCents: 500 * items.length,
  reconciliation: {
    matches: true,
    itemsSumCents: 500 * items.length,
    computedTotalCents: 500 * items.length,
    discrepancyCents: 0,
    reason: null,
  },
  model: "fixture",
  provider: "fixture",
});

const addReceipt = (group: string, ocr: unknown) =>
  ctx.db.db.insert(schema.receipts).values({
    groupId: group,
    status: "ready",
    contentType: "image/jpeg",
    sizeBytes: 10,
    originalKey: "x",
    ocr,
  });

beforeAll(async () => {
  ctx = await startTestContext();
  [ana, bo, cy] = await Promise.all([
    signUpVerified(ctx, "Ana", "ana@example.com"),
    signUpVerified(ctx, "Bo", "bo@example.com"),
    signUpVerified(ctx, "Cy", "cy@example.com"),
  ]);
  const group = GroupDetailSchema.parse(
    await (await api("/api/groups", { cookie: ana, body: { name: "Flat 4B" } })).json(),
  );
  groupId = group.id;
  A = group.myParticipantId;
  const invite = InviteSchema.parse(
    await (await api(`/api/groups/${groupId}/invites`, { cookie: ana, body: {} })).json(),
  );
  await api(`/api/invites/${invite.code}/accept`, { cookie: bo, body: {} });
  const detail = GroupDetailSchema.parse(
    await (await api(`/api/groups/${groupId}`, { cookie: ana })).json(),
  );
  B = detail.participants.find((p) => p.displayName === "Bo")!.id;

  const posted = [
    expense(
      "Trader Joe's",
      "2026-10-03",
      [
        ["Organic bananas", 300],
        ["Oat milk", 500],
      ],
      "groceries",
    ),
    expense("Rent, October", "2026-10-01", [["Rent", 200_000]], "rent"),
    expense(
      "Pizza night",
      "2026-11-05",
      [
        ["Margherita", 1_800],
        ["Garlic knots", 600],
      ],
      "dining",
    ),
    expense("Electric bill", "2026-11-20", [["PG&E", 9_000]], "utilities", B),
    expense("Rent, November", "2026-11-01", [["Rent", 200_000]], "rent"),
    // No category: defaults to "other".
    expense("Bananas again", "2026-11-28", [["Bananas", 200]]),
  ];
  for (const e of posted) {
    const res = await api(`/api/groups/${groupId}/expenses`, { cookie: ana, body: e });
    expect(res.status).toBe(201);
    const created = ExpenseDetailSchema.parse(await res.json());
    if (e.description === "Pizza night") pizzaId = created.id;
  }

  await addReceipt(
    groupId,
    receiptOcr("Costco Wholesale", "2026-11-15", ["Kirkland coffee", "Rice 20lb"]),
  );
  // No printed date: falls back to the upload day.
  await addReceipt(groupId, receiptOcr("Corner Bistro", null, ["Banana bread"]));

  // A second group with matching words, which must never show up for Flat 4B.
  const other = GroupDetailSchema.parse(
    await (await api("/api/groups", { cookie: cy, body: { name: "Cy's trip" } })).json(),
  );
  otherGroupId = other.id;
  await api(`/api/groups/${otherGroupId}/expenses`, {
    cookie: cy,
    body: {
      description: "Pizza and bananas",
      spentOn: "2026-11-05",
      payerId: other.myParticipantId,
      items: [
        {
          name: "Bananas",
          amountCents: 100,
          quantity: 1,
          split: { kind: "equal", participantIds: [other.myParticipantId] },
        },
      ],
      adjustments: [],
    },
  });
  await addReceipt(otherGroupId, receiptOcr("Costco", "2026-11-15", ["Bananas"]));
});

afterAll(async () => {
  await ctx?.stop();
});

describe("archive search", () => {
  it("finds expenses by description and by item name, as word prefixes", async () => {
    const byItem = await search("q=banan");
    expect(byItem.expenses.map((e) => e.description)).toEqual(["Bananas again", "Trader Joe's"]);
    expect(byItem.expenses[1]!.matchedItems).toEqual(["Organic bananas"]);
    expect(byItem.receipts.map((r) => r.merchant)).toEqual(["Corner Bistro"]);
    expect(byItem.receipts[0]!.matchedItems).toEqual(["Banana bread"]);

    const byName = await search(`q=${encodeURIComponent("trader joe's")}`);
    expect(byName.expenses.map((e) => e.description)).toEqual(["Trader Joe's"]);
    expect(byName.expenses[0]!.matchedItems).toEqual([]);
    expect(byName.expenses[0]!.category).toBe("groceries");
  });

  it("requires every word, in any field", async () => {
    expect((await search("q=pizza+garlic")).expenses.map((e) => e.description)).toEqual([
      "Pizza night",
    ]);
    expect((await search("q=pizza+bananas")).expenses).toEqual([]);
  });

  it("searches receipts by merchant and line items", async () => {
    const r = await search("q=kirkland");
    expect(r.expenses).toEqual([]);
    expect(r.receipts).toMatchObject([
      {
        merchant: "Costco Wholesale",
        date: "2026-11-15",
        status: "ready",
        totalCents: 1000,
        currency: "USD",
        matchedItems: ["Kirkland coffee"],
      },
    ]);
    expect((await search("q=costco")).receipts).toHaveLength(1);
  });

  it("filters by date range, with or without words", async () => {
    const nov = await search("from=2026-11-01&to=2026-11-30");
    expect(nov.expenses.map((e) => e.spentOn)).toEqual([
      "2026-11-28",
      "2026-11-20",
      "2026-11-05",
      "2026-11-01",
    ]);
    expect(nov.receipts.map((r) => r.merchant)).toEqual(["Costco Wholesale"]);
    expect(nov.expenses.find((e) => e.description === "Electric bill")!.payerId).toBe(B);

    const octRent = await search("q=rent&from=2026-10-01&to=2026-10-31");
    expect(octRent.expenses.map((e) => e.description)).toEqual(["Rent, October"]);
    expect(octRent.truncated).toBe(false);
  });

  it("treats query syntax as plain words", async () => {
    for (const q of ["pizza & !rent", "pizza:*|rent", "'pizza'", "(pizza)"]) {
      const r = await search(`q=${encodeURIComponent(q)}`);
      expect(r.expenses.every((e) => e.description === "Pizza night")).toBe(true);
    }
    // Nothing searchable: same as no words.
    expect((await search(`q=${encodeURIComponent("&!:*")}`)).expenses).toHaveLength(6);
  });

  it("only searches the current version of live expenses", async () => {
    const edited = await api(`/api/groups/${groupId}/expenses/${pizzaId}`, {
      method: "PUT",
      cookie: ana,
      body: expense("Calzone night", "2026-11-05", [["Calzone", 2_400]], "dining"),
    });
    expect(edited.status).toBe(200);
    expect((await search("q=pizza")).expenses).toEqual([]);
    expect((await search("q=calzone")).expenses.map((e) => e.id)).toEqual([pizzaId]);

    const deleted = await api(`/api/groups/${groupId}/expenses/${pizzaId}`, {
      method: "DELETE",
      cookie: ana,
    });
    expect(deleted.status).toBe(204);
    expect((await search("q=calzone")).expenses).toEqual([]);

    // Put it back for the insight tests.
    const again = await api(`/api/groups/${groupId}/expenses`, {
      cookie: ana,
      body: expense(
        "Pizza night",
        "2026-11-05",
        [
          ["Margherita", 1_800],
          ["Garlic knots", 600],
        ],
        "dining",
      ),
    });
    expect(again.status).toBe(201);
  });

  it("never returns another group's bills or receipts", async () => {
    const mine = await search("q=bananas", cy, otherGroupId);
    expect(mine.expenses.map((e) => e.description)).toEqual(["Pizza and bananas"]);
    expect(mine.receipts.map((r) => r.merchant)).toEqual(["Costco"]);
    const ours = await search("q=costco");
    expect(ours.receipts.map((r) => r.merchant)).toEqual(["Costco Wholesale"]);
  });

  it("is for members only, and validates its input", async () => {
    expect((await api(`/api/groups/${groupId}/search?q=rent`, { cookie: cy })).status).toBe(404);
    expect((await api(`/api/groups/${groupId}/search?q=rent`)).status).toBe(401);
    expect((await api(`/api/groups/not-a-uuid/search?q=rent`, { cookie: ana })).status).toBe(404);
    expect(
      (await api(`/api/groups/${groupId}/search?from=2026-12-01&to=2026-11-01`, { cookie: ana }))
        .status,
    ).toBe(400);
    expect(
      (await api(`/api/groups/${groupId}/search?q=${"x".repeat(201)}`, { cookie: ana })).status,
    ).toBe(400);
  });
});

describe("monthly insights", () => {
  it("totals one month per person (their share) and per category", async () => {
    const r = await insights("from=2026-11&to=2026-11");
    expect(r).toMatchObject({ currency: "USD", from: "2026-11", to: "2026-11", count: 4 });
    expect(r.totalCents).toBe(200_000 + 2_400 + 9_000 + 200);
    expect(r.categories).toEqual([
      { category: "rent", totalCents: 200_000, count: 1 },
      { category: "utilities", totalCents: 9_000, count: 1 },
      { category: "dining", totalCents: 2_400, count: 1 },
      { category: "other", totalCents: 200, count: 1 },
    ]);
    const share = Object.fromEntries(r.people.map((p) => [p.name, p.shareCents]));
    expect(share).toEqual({ Ana: 105_800, Bo: 105_800 });
    const paid = Object.fromEntries(r.people.map((p) => [p.name, p.paidCents]));
    expect(paid).toEqual({ Ana: 202_600, Bo: 9_000 });
    expect(r.months).toHaveLength(1);
  });

  it("breaks a range down by month, empty months included", async () => {
    const r = await insights("from=2026-09&to=2026-11");
    expect(r.months.map((m) => [m.month, m.count, m.totalCents])).toEqual([
      ["2026-09", 0, 0],
      ["2026-10", 2, 200_800],
      ["2026-11", 4, 211_600],
    ]);
    expect(r.months[0]!.people.map((p) => p.shareCents)).toEqual([0, 0]);
    expect(r.months[1]!.categories.map((c) => c.category)).toEqual(["rent", "groceries"]);
    expect(r.totalCents).toBe(200_800 + 211_600);
  });

  it("defaults to the current month and treats one bound as that month", async () => {
    const now = new Date().toISOString().slice(0, 7);
    const r = await insights("");
    expect([r.from, r.to]).toEqual([now, now]);
    const oct = await insights("from=2026-10");
    expect([oct.from, oct.to, oct.count]).toEqual(["2026-10", "2026-10", 2]);
  });

  it("is for members only, and validates its input", async () => {
    expect((await api(`/api/groups/${groupId}/insights`, { cookie: cy })).status).toBe(404);
    expect((await api(`/api/groups/${groupId}/insights`)).status).toBe(401);
    for (const q of [
      "from=2026-13",
      "from=2026-11-01",
      "from=2026-11&to=2026-10",
      "from=2020-01&to=2026-11",
    ]) {
      expect((await api(`/api/groups/${groupId}/insights?${q}`, { cookie: ana })).status).toBe(400);
    }
  });

  it("keeps the category through edits and shows it on expenses", async () => {
    const list = await (await api(`/api/groups/${groupId}/expenses`, { cookie: ana })).json();
    const rent = (list as { expenses: { description: string; category: string }[] }).expenses.find(
      (e) => e.description === "Rent, November",
    );
    expect(rent?.category).toBe("rent");
    const bad = await api(`/api/groups/${groupId}/expenses`, {
      cookie: ana,
      body: { ...expense("Gym", "2026-11-02", [["Gym", 100]]), category: "fitness" },
    });
    expect(bad.status).toBe(400);
  });
});

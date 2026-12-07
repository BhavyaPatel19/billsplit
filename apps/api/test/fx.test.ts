import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AcceptInviteResponseSchema,
  BalancesResponseSchema,
  ExpenseDetailSchema,
  ExpenseListResponseSchema,
  FxQuoteSchema,
  GroupDetailSchema,
  InviteSchema,
  ParticipantSchema,
  SettlementSchema,
  type BalancesResponse,
  type ExpenseBody,
} from "@billsplit/contracts";
import { request, signUpVerified, startTestContext, type TestContext } from "./helpers.js";

let ctx: TestContext;
let ana = "";
let bo = "";
let outsider = "";
let groupId = "";
let A = "";
let B = "";
let R = "";

const api = (
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
) => request(ctx.app, path, init);

async function balances(): Promise<BalancesResponse> {
  const res = await api(`/api/groups/${groupId}/balances`, { cookie: ana });
  expect(res.status).toBe(200);
  return BalancesResponseSchema.parse(await res.json());
}
const net = (b: BalancesResponse) =>
  Object.fromEntries(b.balances.map((x) => [x.participantId, x.netCents]));

/** 100.00 in some currency, split equally three ways. */
const bill = (overrides: Partial<ExpenseBody> = {}): ExpenseBody => ({
  description: "Paella in Valencia",
  spentOn: "2026-11-08",
  payerId: A,
  items: [
    {
      name: "Paella",
      amountCents: 10000,
      quantity: 1,
      split: { kind: "equal", participantIds: [A, B, R] },
    },
  ],
  adjustments: [],
  ...overrides,
});

async function post(body: ExpenseBody, cookie = ana) {
  const res = await api(`/api/groups/${groupId}/expenses`, { cookie, body });
  return { status: res.status, json: await res.json() };
}

beforeAll(async () => {
  ctx = await startTestContext();
  [ana, bo, outsider] = await Promise.all([
    signUpVerified(ctx, "Ana", "ana@example.com"),
    signUpVerified(ctx, "Bo", "bo@example.com"),
    signUpVerified(ctx, "Out", "out@example.com"),
  ]);
  const group = GroupDetailSchema.parse(
    await (
      await api("/api/groups", { cookie: ana, body: { name: "Spain trip", currency: "USD" } })
    ).json(),
  );
  groupId = group.id;
  A = group.myParticipantId;
  R = ParticipantSchema.parse(
    await (
      await api(`/api/groups/${groupId}/participants`, {
        cookie: ana,
        body: { displayName: "Rahul" },
      })
    ).json(),
  ).id;
  const invite = InviteSchema.parse(
    await (await api(`/api/groups/${groupId}/invites`, { cookie: ana, body: {} })).json(),
  );
  B = AcceptInviteResponseSchema.parse(
    await (await api(`/api/invites/${invite.code}/accept`, { cookie: bo, body: {} })).json(),
  ).participantId;
});

afterAll(async () => {
  await ctx?.stop();
});

describe("currency codes", () => {
  it("only accepts ISO 4217 codes", async () => {
    const res = await api("/api/groups", { cookie: ana, body: { name: "X", currency: "XYZ" } });
    expect(res.status).toBe(400);
    expect((await post(bill({ currency: "ABC" }))).status).toBe(400);
  });
});

describe("GET /groups/:id/fx", () => {
  it("quotes the reference rate into the group currency and caches it per day", async () => {
    const before = ctx.fxProvider.calls;
    const res = await api(`/api/groups/${groupId}/fx?from=EUR&on=2026-11-08`, { cookie: bo });
    expect(res.status).toBe(200);
    expect(FxQuoteSchema.parse(await res.json())).toEqual({
      from: "EUR",
      to: "USD",
      rate: "1.08",
      source: "ecb",
      asOf: "2026-11-08",
    });
    await api(`/api/groups/${groupId}/fx?from=EUR&on=2026-11-08`, { cookie: ana });
    expect(ctx.fxProvider.calls).toBe(before + 1);
  });

  it("is for members only", async () => {
    const res = await api(`/api/groups/${groupId}/fx?from=EUR`, { cookie: outsider });
    expect(res.status).toBe(404);
  });

  it("refuses unknown codes, the group's own currency and days before the series", async () => {
    for (const q of ["from=XYZ", "from=usd", "from=USD", "from=EUR&on=1998-12-31"]) {
      const res = await api(`/api/groups/${groupId}/fx?${q}`, { cookie: ana });
      expect(res.status, q).toBe(400);
    }
  });

  it("answers 422 for a currency the source does not publish", async () => {
    const res = await api(`/api/groups/${groupId}/fx?from=CHF`, { cookie: ana });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ details: { code: "fx_unsupported" } });
  });
});

describe("expenses in another currency", () => {
  let expenseId = "";

  it("splits in the original currency, converts the total once, and shares it out exactly", async () => {
    const { status, json } = await post(bill({ currency: "EUR" }));
    expect(status).toBe(201);
    const e = ExpenseDetailSchema.parse(json);
    expenseId = e.id;
    expect(e.currency).toBe("USD");
    expect(e.totalCents).toBe(10800); // 100.00 EUR at 1.08
    expect(e.original).toEqual({ currency: "EUR", amountCents: 10000 });
    expect(e.fx).toEqual({ rate: "1.08", source: "ecb", asOf: "2026-11-08" });
    // EUR shares 33.34 / 33.33 / 33.33 -> exact USD 36.0072 / 35.9964 / 35.9964, which round
    // separately to 108.01; largest remainder keeps them at the converted total.
    const owed = Object.fromEntries(e.shares.map((s) => [s.participantId, s.owedCents]));
    expect(owed).toEqual({ [A]: 3601, [B]: 3600, [R]: 3599 });
    expect(e.shares.find((s) => s.participantId === A)?.paidCents).toBe(10800);
    // Items stay as entered, in euros.
    expect(e.items[0]?.totalCents).toBe(10000);
    expect(e.items[0]?.perParticipant).toEqual({ [A]: 3334, [B]: 3333, [R]: 3333 });

    expect(net(await balances())).toEqual({ [A]: 7199, [B]: -3600, [R]: -3599 });
  });

  it("keeps the saved rate when market rates move, through edits too", async () => {
    ctx.fxProvider.perEur.set("USD", 1.2);
    const before = await balances();

    const res = await api(`/api/groups/${groupId}/expenses/${expenseId}`, {
      method: "PUT",
      cookie: bo,
      body: bill({ description: "Paella and sangria" }),
    });
    expect(res.status).toBe(200);
    const e = ExpenseDetailSchema.parse(await res.json());
    expect(e.version).toBe(2);
    expect(e.original).toEqual({ currency: "EUR", amountCents: 10000 });
    expect(e.fx).toEqual({ rate: "1.08", source: "ecb", asOf: "2026-11-08" });
    expect(await balances()).toEqual(before);

    // A new bill on the same day reuses the cached rate; another day gets the new one.
    const sameDay = ExpenseDetailSchema.parse((await post(bill({ currency: "EUR" }))).json);
    expect(sameDay.fx?.rate).toBe("1.08");
    const nextDay = ExpenseDetailSchema.parse(
      (await post(bill({ currency: "EUR", spentOn: "2026-11-09" }))).json,
    );
    expect(nextDay.fx?.rate).toBe("1.2");
    expect(nextDay.totalCents).toBe(12000);
    for (const id of [sameDay.id, nextDay.id]) {
      await api(`/api/groups/${groupId}/expenses/${id}`, { method: "DELETE", cookie: ana });
    }
  });

  it("takes a new rate only when the currency changes or one is typed in", async () => {
    const toGbp = ExpenseDetailSchema.parse(
      await (
        await api(`/api/groups/${groupId}/expenses/${expenseId}`, {
          method: "PUT",
          cookie: ana,
          body: bill({ currency: "GBP" }),
        })
      ).json(),
    );
    // 1.2 / 0.85 = 1.41176.. published as 1.4118
    expect(toGbp.fx).toEqual({ rate: "1.4118", source: "ecb", asOf: "2026-11-08" });
    expect(toGbp.totalCents).toBe(14118);

    const manual = ExpenseDetailSchema.parse(
      await (
        await api(`/api/groups/${groupId}/expenses/${expenseId}`, {
          method: "PUT",
          cookie: ana,
          body: bill({ fxRate: "1.25" }),
        })
      ).json(),
    );
    expect(manual.original).toEqual({ currency: "GBP", amountCents: 10000 });
    expect(manual.fx).toEqual({ rate: "1.25", source: "manual", asOf: "2026-11-08" });
    expect(manual.totalCents).toBe(12500);

    const back = ExpenseDetailSchema.parse(
      await (
        await api(`/api/groups/${groupId}/expenses/${expenseId}`, {
          method: "PUT",
          cookie: ana,
          body: bill({ currency: "USD" }),
        })
      ).json(),
    );
    expect(back.original).toBeNull();
    expect(back.fx).toBeNull();
    expect(back.totalCents).toBe(10000);
  });

  it("converts between currencies with different minor units", async () => {
    // 1,000 JPY (no minor unit) at 1.2 / 162.5 = 0.0073846.. -> 0.0073846 USD per yen.
    const e = ExpenseDetailSchema.parse(
      (
        await post(
          bill({
            currency: "JPY",
            items: [
              {
                name: "Ramen",
                amountCents: 1000,
                quantity: 1,
                split: { kind: "equal", participantIds: [A, B] },
              },
            ],
          }),
        )
      ).json,
    );
    expect(e.fx?.rate).toBe("0.0073846");
    expect(e.totalCents).toBe(738); // 7.3846
    expect(e.shares.map((s) => s.owedCents).sort()).toEqual([369, 369]);
    await api(`/api/groups/${groupId}/expenses/${e.id}`, { method: "DELETE", cookie: ana });
  });

  it("lists original amounts alongside converted ones", async () => {
    await post(bill({ currency: "EUR", spentOn: "2026-11-10", description: "Tapas" }));
    const list = ExpenseListResponseSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses`, { cookie: ana })).json(),
    );
    const tapas = list.expenses.find((x) => x.description === "Tapas")!;
    expect(tapas.original).toEqual({ currency: "EUR", amountCents: 10000 });
    expect(tapas.totalCents).toBe(12000);
    expect(list.expenses.find((x) => x.id === expenseId)?.original).toBeNull();
  });
});

describe("when the FX source is down", () => {
  it("answers 503 with a code the client can act on, and accepts a typed-in rate", async () => {
    ctx.fxProvider.down = true;
    try {
      const failed = await post(bill({ currency: "CAD", spentOn: "2026-11-12" }));
      expect(failed.status).toBe(503);
      expect(failed.json).toMatchObject({ details: { code: "fx_unavailable" } });

      const manual = await post(bill({ currency: "CAD", spentOn: "2026-11-12", fxRate: "0.74" }));
      expect(manual.status).toBe(201);
      const e = ExpenseDetailSchema.parse(manual.json);
      expect(e.fx).toEqual({ rate: "0.74", source: "manual", asOf: "2026-11-12" });
      expect(e.totalCents).toBe(7400);

      // Rates already cached still work.
      expect((await post(bill({ currency: "EUR", spentOn: "2026-11-10" }))).status).toBe(201);
    } finally {
      ctx.fxProvider.down = false;
    }
  });

  it("rejects rates that are not positive plain decimals", async () => {
    for (const fxRate of ["0", "0.000", "-1", "abc", "1e5", "Infinity", "NaN", "1.1234567890123"]) {
      const { status } = await post(bill({ currency: "CAD", fxRate }));
      expect(status, fxRate).toBe(400);
    }
    expect((await post(bill({ fxRate: "1.1" }))).status).toBe(400); // already in USD
  });
});

describe("mixed-currency balances and payments", () => {
  it("adds every bill in the group currency, still summing to zero", async () => {
    const b = await balances();
    expect(b.currency).toBe("USD");
    expect(b.balances.reduce((s, x) => s + x.netCents, 0)).toBe(0);

    const list = ExpenseListResponseSchema.parse(
      await (await api(`/api/groups/${groupId}/expenses`, { cookie: ana })).json(),
    );
    const expected: Record<string, number> = { [A]: 0, [B]: 0, [R]: 0 };
    for (const e of list.expenses) {
      expect(e.shares.reduce((s, x) => s + x.owedCents, 0)).toBe(e.totalCents);
      for (const s of e.shares) expected[s.participantId]! += s.paidCents - s.owedCents;
    }
    expect(net(b)).toEqual(expected);
  });

  it("records a payment in another currency at today's rate", async () => {
    const before = net(await balances());
    const res = await api(`/api/groups/${groupId}/settlements`, {
      cookie: bo,
      body: { fromId: B, toId: A, amountCents: 5000, currency: "EUR" },
    });
    expect(res.status).toBe(201);
    const s = SettlementSchema.parse(await res.json());
    expect(s.amountCents).toBe(6000);
    expect(s.currency).toBe("USD");
    expect(s.original).toEqual({ currency: "EUR", amountCents: 5000 });
    expect(s.fx).toMatchObject({ rate: "1.2", source: "ecb" });

    const after = net(await balances());
    expect(after[B]).toBe(before[B]! + 6000);
    expect(after[A]).toBe(before[A]! - 6000);
  });

  it("refuses a payment that converts to nothing", async () => {
    const res = await api(`/api/groups/${groupId}/settlements`, {
      cookie: bo,
      body: { fromId: B, toId: A, amountCents: 1, currency: "JPY", fxRate: "0.001" },
    });
    expect(res.status).toBe(400);
  });
});

describe("group currency", () => {
  it("can only change before anything is recorded", async () => {
    const locked = await api(`/api/groups/${groupId}`, {
      method: "PATCH",
      cookie: ana,
      body: { currency: "EUR" },
    });
    expect(locked.status).toBe(409);

    const fresh = GroupDetailSchema.parse(
      await (await api("/api/groups", { cookie: ana, body: { name: "New flat" } })).json(),
    );
    const res = await api(`/api/groups/${fresh.id}`, {
      method: "PATCH",
      cookie: ana,
      body: { currency: "EUR" },
    });
    expect(res.status).toBe(200);
    expect(GroupDetailSchema.parse(await res.json()).currency).toBe("EUR");
  });

  it("is the owner's to change", async () => {
    const res = await api(`/api/groups/${groupId}`, {
      method: "PATCH",
      cookie: bo,
      body: { currency: "EUR" },
    });
    expect(res.status).toBe(403);
  });
});

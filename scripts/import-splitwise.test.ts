import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPlan, mapCategory, parseCsv, toCents } from "./import-splitwise.ts";

const SAMPLE = [
  "Date,Description,Category,Cost,Currency,Ana Lee,Bo Kim,Cy Day",
  "",
  '2025-01-05,"Groceries, Costco",Groceries,90.00,USD,60.00,-30.00,-30.00',
  "2025-01-09,Dinner,Dining out,60.00,USD,10.00,10.00,-20.00",
  "2025-01-10,Taxi,Taxi,12.00,USD,-12.00,12.00,0.00",
  "2025-02-01,Bo K. paid Ana L.,Payment,30.00,USD,-30.00,30.00,0.00",
  "",
  "2025-02-02,Total balance, , ,USD,28.00,22.00,-50.00",
  "",
].join("\n");

test("parses quoted CSV fields", () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e"""\r\n1,2,3'), [
    ["a", "b, c", 'd "e"'],
    ["1", "2", "3"],
  ]);
});

test("converts amounts to cents", () => {
  assert.equal(toCents("12.3"), 1230);
  assert.equal(toCents("-0.05"), -5);
  assert.equal(toCents("1,234.56"), 123456);
  assert.equal(toCents(""), 0);
  assert.throws(() => toCents("abc"));
});

test("maps categories", () => {
  assert.equal(mapCategory("Groceries"), "groceries");
  assert.equal(mapCategory("Dining out"), "dining");
  assert.equal(mapCategory("Gas/fuel"), "transport");
  assert.equal(mapCategory("Heat/gas"), "utilities");
  assert.equal(mapCategory("General"), "other");
});

test("rebuilds single-payer bills exactly", () => {
  const plan = buildPlan(SAMPLE, "Trip", "Ana Lee");
  const groceries = plan.expenses.find((e) => e.description === "Groceries, Costco")!;
  assert.equal(groceries.payer, "Ana Lee");
  assert.equal(groceries.totalCents, 9000);
  assert.deepEqual(Object.fromEntries(groceries.owed), {
    "Ana Lee": 3000,
    "Bo Kim": 3000,
    "Cy Day": 3000,
  });
  assert.equal(groceries.category, "groceries");

  const taxi = plan.expenses.find((e) => e.description === "Taxi")!;
  assert.equal(taxi.payer, "Bo Kim");
  assert.deepEqual(Object.fromEntries(taxi.owed), { "Ana Lee": 1200 });
});

test("splits a bill with several payers into one expense each, keeping balances", () => {
  const plan = buildPlan(SAMPLE, "Trip", "Ana Lee");
  const parts = plan.expenses.filter((e) => e.description.startsWith("Dinner"));
  assert.equal(parts.length, 2);
  assert.deepEqual(
    parts.map((p) => [p.payer, p.totalCents, Object.fromEntries(p.owed)]),
    [
      ["Ana Lee", 1000, { "Cy Day": 1000 }],
      ["Bo Kim", 1000, { "Cy Day": 1000 }],
    ],
  );
  assert.ok(plan.warnings.some((w) => w.includes("several payers")));
});

test("turns payments into settlements from the payer", () => {
  const plan = buildPlan(SAMPLE, "Trip", "Ana Lee");
  assert.equal(plan.payments.length, 1);
  assert.equal(plan.payments[0]!.from, "Bo Kim");
  assert.equal(plan.payments[0]!.to, "Ana Lee");
  assert.equal(plan.payments[0]!.amountCents, 3000);
  assert.match(plan.payments[0]!.note, /2025-02-01/);
});

test("treats Settle all balances as a payment even when filed under General", () => {
  const csv = [
    "Date,Description,Category,Cost,Currency,Ana Lee,Bo Kim",
    "",
    "2025-01-05,Cabin,General,100.00,USD,50.00,-50.00",
    "2025-01-09,Settle all balances,General,50.00,USD,-50.00,50.00",
    "",
    "2025-01-10,Total balance, , ,USD,0.00,0.00",
    "",
  ].join("\n");
  const plan = buildPlan(csv, "Trip", "Ana Lee");
  assert.equal(plan.expenses.length, 1);
  assert.equal(plan.payments.length, 1);
  assert.deepEqual(
    [plan.payments[0]!.from, plan.payments[0]!.to, plan.payments[0]!.amountCents],
    ["Bo Kim", "Ana Lee", 5000],
  );
});

test("final balances match the Total balance row", () => {
  const plan = buildPlan(SAMPLE, "Trip", "Ana Lee");
  assert.deepEqual(Object.fromEntries(plan.expected.get("USD")!), Object.fromEntries(plan.totals!));
});

test("keys are stable across runs and unique per row", () => {
  const a = buildPlan(SAMPLE, "Trip", "Ana Lee");
  const b = buildPlan(SAMPLE, "Trip", "Ana Lee");
  const keys = [...a.expenses, ...a.payments].map((x) => x.key);
  assert.deepEqual(
    keys,
    [...b.expenses, ...b.payments].map((x) => x.key),
  );
  assert.equal(new Set(keys).size, keys.length);
});

test("rejects an unknown --me", () => {
  assert.throws(() => buildPlan(SAMPLE, "Trip", "Nobody"), /not a column/);
});

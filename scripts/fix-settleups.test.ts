import assert from "node:assert/strict";
import { test } from "node:test";
import { planFixes, type ReportExpense } from "./fix-settleups.ts";

const H = "h";
const B = "b";
const R = "r";

const e = (p: Partial<ReportExpense>): ReportExpense => ({
  id: "x",
  spentOn: "2026-12-17",
  description: "Settle all balances",
  payerId: H,
  totalCents: 9348,
  shares: { [B]: 9348 },
  ...p,
});

test("a one-to-one settle-up becomes a payment from the payer", () => {
  assert.deepEqual(planFixes([e({ id: "1" })]).fixes, [
    { expenseId: "1", spentOn: "2026-12-17", fromId: H, toId: B, amountCents: 9348 },
  ]);
});

test("other expenses are left alone", () => {
  const { fixes, skipped } = planFixes([e({ description: "Gas" })]);
  assert.equal(fixes.length, 0);
  assert.equal(skipped.length, 0);
});

test("a settle-up shared by several people, or with a payer share, is skipped", () => {
  const { fixes, skipped } = planFixes([
    e({ shares: { [B]: 5000, [R]: 4348 } }),
    e({ shares: { [B]: 9000, [H]: 348 } }),
  ]);
  assert.equal(fixes.length, 0);
  assert.equal(skipped.length, 2);
});

/**
 * Turns Splitwise "Settle all balances" rows that an older importer stored as expenses into
 * payments. Each one is a single person (the payer) covering another's whole share, which is
 * the same as a payment from the payer to that person, so every balance stays the same; totals,
 * shares and "got back" become right.
 *
 *   node scripts/fix-settleups.ts "joshua tree" ["padmavati bhojnalay" ...] [--apply]
 *
 * Without --apply it only lists what it would change. With --apply it needs BILLSPLIT_COOKIE
 * (and optionally BILLSPLIT_URL, default the live site), like the importer. Safe to re-run: the
 * payment carries an Idempotency-Key from the expense id, and a fixed expense is gone.
 */
import { Api } from "./import-splitwise.ts";

const SETTLE = /^settle all balances$/i;

export interface ReportExpense {
  id: string;
  spentOn: string;
  description: string;
  payerId: string;
  totalCents: number;
  shares: Record<string, number>;
}

export interface Fix {
  expenseId: string;
  spentOn: string;
  fromId: string;
  toId: string;
  amountCents: number;
}

/** The expenses that are really payments, and the payment each becomes. */
export function planFixes(expenses: readonly ReportExpense[]): {
  fixes: Fix[];
  skipped: string[];
} {
  const fixes: Fix[] = [];
  const skipped: string[] = [];
  for (const e of expenses) {
    if (!SETTLE.test(e.description.trim())) continue;
    const owing = Object.entries(e.shares).filter(([pid, c]) => c !== 0 && pid !== e.payerId);
    const payerShare = e.shares[e.payerId] ?? 0;
    const [only] = owing;
    if (owing.length !== 1 || !only || payerShare !== 0 || only[1] !== e.totalCents) {
      skipped.push(`${e.spentOn} ${e.description}: not a one-to-one settle-up, left alone`);
      continue;
    }
    fixes.push({
      expenseId: e.id,
      spentOn: e.spentOn,
      fromId: e.payerId,
      toId: only[0],
      amountCents: e.totalCents,
    });
  }
  return { fixes, skipped };
}

type Report = {
  people: { participantId: string; name: string }[];
  expenses: ReportExpense[];
};
type Balances = { balances: { participantId: string; netCents: number }[] };

const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;

async function fixGroup(api: Api, groupId: string, name: string, apply: boolean) {
  const report = await api.call<Report>("GET", `/groups/${groupId}/report`);
  const who = (pid: string) => report.people.find((p) => p.participantId === pid)?.name ?? pid;
  const { fixes, skipped } = planFixes(report.expenses);
  console.log(`\n${name}: ${fixes.length} to turn into payments`);
  for (const s of skipped) console.log(`  skip ${s}`);
  for (const f of fixes) {
    console.log(`  ${f.spentOn} ${who(f.fromId)} paid ${who(f.toId)} ${fmt(f.amountCents)}`);
  }
  if (!apply || fixes.length === 0) return true;

  const before = await api.call<Balances>("GET", `/groups/${groupId}/balances`);
  for (const f of fixes) {
    await api.call(
      "POST",
      `/groups/${groupId}/settlements`,
      {
        fromId: f.fromId,
        toId: f.toId,
        amountCents: f.amountCents,
        note: `Settle all balances (Splitwise, ${f.spentOn})`,
      },
      `fix-settleup-${f.expenseId}`,
    );
    await api.call("DELETE", `/groups/${groupId}/expenses/${f.expenseId}`);
  }
  const after = await api.call<Balances>("GET", `/groups/${groupId}/balances`);
  const net = (b: Balances) =>
    JSON.stringify(
      b.balances.map((x) => [x.participantId, x.netCents]).sort((a, z) => (a[0]! < z[0]! ? -1 : 1)),
    );
  const same = net(before) === net(after);
  console.log(same ? "  Balances unchanged." : "  WARNING: balances changed, check the group.");
  return same;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const names = args.filter((a) => !a.startsWith("--"));
  if (names.length === 0) {
    console.error('Usage: node scripts/fix-settleups.ts "group name" [...] [--apply]');
    process.exit(2);
  }
  const cookie = process.env.BILLSPLIT_COOKIE;
  if (!cookie) throw new Error("Set BILLSPLIT_COOKIE to your browser's Cookie header for the site");
  const base = (process.env.BILLSPLIT_URL ?? "https://3.13.207.26.sslip.io").replace(/\/$/, "");
  const api = new Api(base, cookie);
  const { groups } = await api.call<{ groups: { id: string; name: string }[] }>("GET", "/groups");
  let ok = true;
  for (const name of names) {
    const g = groups.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!g) {
      console.log(`\n${name}: no such group, skipped`);
      ok = false;
      continue;
    }
    ok = (await fixGroup(api, g.id, g.name, apply)) && ok;
  }
  if (!apply) console.log("\nDry run. Add --apply to change them.");
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

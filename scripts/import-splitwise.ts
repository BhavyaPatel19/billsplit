/**
 * Imports a Splitwise group export ("Export as spreadsheet") into BillSplit through the public
 * API, signed in as you. Nothing on the server changes: it creates a group, a placeholder for
 * each other member, the expenses and the payments, exactly as the web app would.
 *
 *   node scripts/import-splitwise.ts <export.csv> --me "Your Name" [--group "Name"] [--apply]
 *
 * Without --apply it only parses the file and prints what it would create (no network).
 * With --apply it needs BILLSPLIT_COOKIE (the Cookie header of a signed-in browser session)
 * and optionally BILLSPLIT_URL (defaults to the live site). Re-running is safe: every request
 * carries an Idempotency-Key derived from the row, so nothing is created twice.
 *
 * Splitwise exports one column per member holding their net for each row (what they paid minus
 * their share). For a bill one person paid, that gives the split back exactly. A bill several
 * people paid is imported as one expense per payer, which keeps every balance exact.
 * BillSplit records payments on the day they are imported, so the Splitwise date goes in the note.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

export type Category = "groceries" | "rent" | "utilities" | "dining" | "transport" | "other";

export interface Row {
  line: number;
  date: string;
  description: string;
  category: string;
  costCents: number;
  currency: string;
  /** Member name -> net cents (positive: paid more than their share). */
  nets: Map<string, number>;
}

export interface PlannedExpense {
  key: string;
  description: string;
  category: Category;
  spentOn: string;
  currency: string;
  payer: string;
  totalCents: number;
  /** Member name -> share in cents; sums to totalCents. */
  owed: Map<string, number>;
}

export interface PlannedPayment {
  key: string;
  from: string;
  to: string;
  amountCents: number;
  currency: string;
  note: string;
}

export interface Plan {
  members: string[];
  expenses: PlannedExpense[];
  payments: PlannedPayment[];
  /** Expected final net per member and currency, from the rows. */
  expected: Map<string, Map<string, number>>;
  /** Splitwise's own "Total balance" row, when present. */
  totals: Map<string, number> | null;
  warnings: string[];
}

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** "12.34", "-0.5", "1,234.00" -> cents. Throws on anything else. */
export function toCents(raw: string): number {
  const s = raw.trim().replace(/,/g, "");
  if (s === "") return 0;
  const m = /^(-)?(\d*)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m || (m[2] === "" && m[3] === undefined)) throw new Error(`Not an amount: "${raw}"`);
  const cents = Number(m[2] || "0") * 100 + Number((m[3] ?? "").padEnd(2, "0") || "0");
  return m[1] ? -cents : cents;
}

const CATEGORY_MAP: [RegExp, Category][] = [
  [/payment/i, "other"],
  [/grocer|household supplies/i, "groceries"],
  [/rent|mortgage/i, "rent"],
  [/electric|heat|gas\/|water|internet|phone|tv|trash|utilit|cleaning/i, "utilities"],
  [/dining|food|liquor|restaurant|coffee/i, "dining"],
  [/taxi|bus|train|plane|car|fuel|gas\/fuel|parking|bicycle|transport/i, "transport"],
];

export function mapCategory(splitwise: string): Category {
  if (/^gas\/fuel$/i.test(splitwise.trim())) return "transport";
  for (const [re, cat] of CATEGORY_MAP) if (re.test(splitwise)) return cat;
  return "other";
}

export function readRows(text: string): {
  members: string[];
  rows: Row[];
  totals: Map<string, number> | null;
} {
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  const header = table[0]?.map((h) => h.trim());
  const expectedHead = ["Date", "Description", "Category", "Cost", "Currency"];
  if (!header || expectedHead.some((h, i) => header[i]?.toLowerCase() !== h.toLowerCase())) {
    throw new Error(`Expected a Splitwise export starting with ${expectedHead.join(",")}`);
  }
  const members = header.slice(5).filter((m) => m !== "");
  const rows: Row[] = [];
  let totals: Map<string, number> | null = null;
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const nets = new Map(members.map((m, j) => [m, toCents(cells[5 + j] ?? "")]));
    if (/^total balance$/i.test(cells[1]?.trim() ?? "")) {
      totals = nets;
      return;
    }
    const date = cells[0]!.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Line ${line}: bad date "${cells[0]}"`);
    rows.push({
      line,
      date,
      description: cells[1]!.trim() || "Expense",
      category: cells[2]?.trim() ?? "",
      costCents: toCents(cells[3] ?? ""),
      currency: (cells[4] ?? "").trim().toUpperCase() || "USD",
      nets,
    });
  });
  return { members, rows, totals };
}

function keyFor(groupName: string, row: Row, part: number): string {
  const nets = [...row.nets].map(([m, c]) => `${m}=${c}`).join(";");
  return (
    "splitwise:" +
    createHash("sha256")
      .update(
        `${groupName}|${row.date}|${row.description}|${row.costCents}|${row.currency}|${nets}|${part}`,
      )
      .digest("hex")
      .slice(0, 40)
  );
}

/** Pairs creditors with debtors greedily: the transfers that reproduce a set of nets. */
function pairUp(nets: Map<string, number>): { from: string; to: string; cents: number }[] {
  const pos = [...nets].filter(([, c]) => c > 0).map(([m, c]) => ({ m, c }));
  const neg = [...nets].filter(([, c]) => c < 0).map(([m, c]) => ({ m, c: -c }));
  const out: { from: string; to: string; cents: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < pos.length && j < neg.length) {
    const cents = Math.min(pos[i]!.c, neg[j]!.c);
    out.push({ from: neg[j]!.m, to: pos[i]!.m, cents });
    pos[i]!.c -= cents;
    neg[j]!.c -= cents;
    if (pos[i]!.c === 0) i++;
    if (neg[j]!.c === 0) j++;
  }
  return out;
}

export function buildPlan(text: string, groupName: string, me: string): Plan {
  const { members, rows, totals } = readRows(text);
  if (!members.includes(me)) {
    throw new Error(`--me "${me}" is not a column. Members: ${members.join(", ")}`);
  }
  const plan: Plan = {
    members,
    expenses: [],
    payments: [],
    expected: new Map(),
    totals,
    warnings: [],
  };

  for (const row of rows) {
    const sum = [...row.nets.values()].reduce((a, b) => a + b, 0);
    if (sum !== 0) {
      plan.warnings.push(
        `Line ${row.line} (${row.description}): nets add up to ${sum} cents, skipped`,
      );
      continue;
    }
    const exp = plan.expected.get(row.currency) ?? new Map<string, number>();
    plan.expected.set(row.currency, exp);
    for (const [m, c] of row.nets) exp.set(m, (exp.get(m) ?? 0) + c);

    const creditors = [...row.nets].filter(([, c]) => c > 0);
    if (creditors.length === 0) continue; // nothing owed (e.g. someone paid only for themselves)

    // Splitwise files "Settle all balances" under General, not Payment: it is still a payment.
    if (/^payment$/i.test(row.category) || /^settle all balances$/i.test(row.description.trim())) {
      for (const [k, t] of pairUp(row.nets).entries()) {
        plan.payments.push({
          key: keyFor(groupName, row, k),
          from: t.to, // the one who handed over money has the positive net
          to: t.from,
          amountCents: t.cents,
          currency: row.currency,
          note: `${row.description} (Splitwise, ${row.date})`.slice(0, 200),
        });
      }
      continue;
    }

    const base = {
      description: row.description.slice(0, 120),
      category: mapCategory(row.category),
      spentOn: row.date,
      currency: row.currency,
    };
    const [payer, payerNet] = creditors[0]!;
    const payerShare = row.costCents - payerNet;
    if (creditors.length === 1 && payerShare >= 0) {
      const owed = new Map<string, number>();
      if (payerShare > 0) owed.set(payer, payerShare);
      for (const [m, c] of row.nets) if (c < 0) owed.set(m, -c);
      plan.expenses.push({
        ...base,
        key: keyFor(groupName, row, 0),
        payer,
        totalCents: row.costCents,
        owed,
      });
      continue;
    }
    // Several payers (or an inconsistent cost): one expense per payer, covering what others owe them.
    plan.warnings.push(
      `Line ${row.line} (${row.description}): several payers, split into one expense each`,
    );
    const byPayer = new Map<string, Map<string, number>>();
    for (const t of pairUp(row.nets)) {
      const owed = byPayer.get(t.to) ?? new Map<string, number>();
      owed.set(t.from, (owed.get(t.from) ?? 0) + t.cents);
      byPayer.set(t.to, owed);
    }
    [...byPayer].forEach(([p, owed], k) => {
      const total = [...owed.values()].reduce((a, b) => a + b, 0);
      plan.expenses.push({
        ...base,
        description: `${base.description} (${p}'s part)`.slice(0, 120),
        key: keyFor(groupName, row, k),
        payer: p,
        totalCents: total,
        owed,
      });
    });
  }
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Network

export class Api {
  private readonly base: string;
  private readonly cookie: string;

  constructor(base: string, cookie: string) {
    this.base = base;
    this.cookie = cookie;
  }

  async call<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${this.base}/api${path}`, {
        method,
        headers: {
          cookie: this.cookie,
          origin: this.base,
          "content-type": "application/json",
          ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 429 && attempt < 5) {
        const wait = Number(res.headers.get("retry-after") ?? "5");
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
      return (text ? JSON.parse(text) : null) as T;
    }
  }
}

interface Participant {
  id: string;
  displayName: string;
  isMe: boolean;
}

async function apply(plan: Plan, groupName: string, me: string, api: Api) {
  const currencies = [...plan.expected.keys()];
  const groupCurrency = currencies[0] ?? "USD";
  if (currencies.length > 1) {
    console.log(
      `Several currencies (${currencies.join(", ")}): the group uses ${groupCurrency} and converts the rest with reference rates.`,
    );
  }

  const who = await api
    .call<{ user: { name: string; email: string } }>("GET", "/me")
    .catch((err: unknown) => {
      if (err instanceof Error && / 401:/.test(err.message)) {
        throw new Error(
          "Not signed in: BILLSPLIT_COOKIE was not accepted. Copy the whole __Secure-billsplit.session_token value again (about 80 characters).",
        );
      }
      throw err;
    });
  console.log(`Signed in as ${who.user.name}.`);
  const { groups } = await api.call<{ groups: { id: string; name: string }[] }>("GET", "/groups");
  let groupId = groups.find((g) => g.name === groupName)?.id;
  if (groupId) console.log(`Using the existing group "${groupName}".`);
  else {
    groupId = (
      await api.call<{ id: string }>("POST", "/groups", {
        name: groupName,
        currency: groupCurrency,
      })
    ).id;
    console.log(`Created group "${groupName}".`);
  }

  const detail = await api.call<{ participants: Participant[] }>("GET", `/groups/${groupId}`);
  const ids = new Map<string, string>();
  const mine = detail.participants.find((p) => p.isMe);
  if (!mine) throw new Error("You are not in that group");
  ids.set(me, mine.id);
  for (const name of plan.members) {
    if (name === me) continue;
    const found = detail.participants.find((p) => p.displayName === name && !p.isMe);
    if (found) ids.set(name, found.id);
    else {
      const created = await api.call<Participant>("POST", `/groups/${groupId}/participants`, {
        displayName: name.slice(0, 80),
      });
      ids.set(name, created.id);
    }
  }
  const id = (name: string) => ids.get(name)!;

  let n = 0;
  const total = plan.expenses.length + plan.payments.length;
  const progress = () => {
    n++;
    if (n % 25 === 0 || n === total) console.log(`  ${n}/${total}`);
  };
  for (const e of plan.expenses) {
    await api.call(
      "POST",
      `/groups/${groupId}/expenses`,
      {
        description: e.description,
        category: e.category,
        spentOn: e.spentOn,
        payerId: id(e.payer),
        items: [
          {
            name: e.description,
            amountCents: e.totalCents,
            quantity: 1,
            split: {
              kind: "exact",
              amounts: [...e.owed].map(([m, amount]) => ({ participantId: id(m), amount })),
            },
          },
        ],
        adjustments: [],
        ...(e.currency !== groupCurrency ? { currency: e.currency } : {}),
      },
      e.key,
    );
    progress();
  }
  for (const p of plan.payments) {
    await api.call(
      "POST",
      `/groups/${groupId}/settlements`,
      {
        fromId: id(p.from),
        toId: id(p.to),
        amountCents: p.amountCents,
        note: p.note,
        ...(p.currency !== groupCurrency ? { currency: p.currency } : {}),
      },
      p.key,
    );
    progress();
  }

  // Check: BillSplit's balances should equal Splitwise's, for a single-currency group.
  const { balances } = await api.call<{ balances: { participantId: string; netCents: number }[] }>(
    "GET",
    `/groups/${groupId}/balances`,
  );
  if (currencies.length <= 1) {
    const want = plan.expected.get(groupCurrency) ?? new Map();
    let ok = true;
    for (const name of plan.members) {
      const got = balances.find((b) => b.participantId === id(name))?.netCents ?? 0;
      const exp = want.get(name) ?? 0;
      if (got !== exp) {
        ok = false;
        console.log(`  MISMATCH ${name}: BillSplit ${fmt(got)}, Splitwise ${fmt(exp)}`);
      }
    }
    console.log(ok ? "Balances match Splitwise exactly." : "Some balances differ (see above).");
  }
  return groupId;
}

const fmt = (c: number) =>
  `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const me = flag("--me");
  if (!file || !me) {
    console.error(
      'Usage: node scripts/import-splitwise.ts <export.csv> --me "Your Name" [--group "Name"] [--apply]',
    );
    process.exit(2);
  }
  const groupName = (
    flag("--group") ??
    basename(file)
      .replace(/\.csv$/i, "")
      .replace(/[_-]+/g, " ")
  ).slice(0, 80);
  const plan = buildPlan(readFileSync(file, "utf8"), groupName, me);

  console.log(`Group "${groupName}": ${plan.members.length} members (${plan.members.join(", ")})`);
  console.log(`  ${plan.expenses.length} expenses, ${plan.payments.length} payments`);
  for (const w of plan.warnings) console.log(`  note: ${w}`);
  for (const [cur, nets] of plan.expected) {
    console.log(
      `  Final balances (${cur}): ${[...nets].map(([m, c]) => `${m} ${fmt(c)}`).join(", ")}`,
    );
  }
  if (plan.totals) {
    const flat = new Map<string, number>();
    for (const nets of plan.expected.values())
      for (const [m, c] of nets) flat.set(m, (flat.get(m) ?? 0) + c);
    const same = plan.members.every((m) => (plan.totals!.get(m) ?? 0) === (flat.get(m) ?? 0));
    console.log(
      same
        ? "  Matches Splitwise's Total balance row."
        : "  Differs from Splitwise's Total balance row (several currencies?).",
    );
  }

  if (!args.includes("--apply")) {
    console.log("\nDry run. Add --apply to import.");
    return;
  }
  const cookie = process.env.BILLSPLIT_COOKIE;
  if (!cookie) throw new Error("Set BILLSPLIT_COOKIE to your browser's Cookie header for the site");
  const base = (process.env.BILLSPLIT_URL ?? "https://3.13.207.26.sslip.io").replace(/\/$/, "");
  const groupId = await apply(plan, groupName, me, new Api(base, cookie));
  console.log(`Done: ${base}/groups/${groupId}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

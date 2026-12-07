import { ISO_CURRENCIES, type FxSnapshot } from "@billsplit/contracts";
import {
  cents,
  convertAllocation,
  currencyDigits,
  normalizeRate,
  SplitError,
} from "@billsplit/split-engine";

const KNOWN = new Set<string>(ISO_CURRENCIES);

/** True for a code the API accepts (the fixed ISO 4217 list). */
export function isCurrency(code: string | null | undefined): code is string {
  return typeof code === "string" && KNOWN.has(code);
}

/** Currency choices for a picker: the group's first, then every other code alphabetically. */
export function currencyOptions(first: string): string[] {
  return [first, ...ISO_CURRENCIES.filter((c) => c !== first)];
}

/** A typed-in rate as the canonical decimal the API stores, or null if it is not a valid rate. */
export function parseRate(input: string): string | null {
  try {
    return normalizeRate(input.trim());
  } catch (err) {
    if (err instanceof SplitError) return null;
    throw err;
  }
}

export interface ConversionPreview {
  total: number;
  /** Participant id -> amount in the group's currency. */
  perPerson: Record<string, number>;
}

/**
 * What the API will store for a bill in another currency: the total converted once, then shared
 * out in proportion to each person's original share, with the same split-engine function the
 * server uses. `totals` must be in the order the server sees participants (payer first, then
 * the split), which is how the form builds them.
 */
export function previewConversion(
  totals: Record<string, number>,
  rate: string,
  from: string,
  to: string,
): ConversionPreview {
  const ids = Object.keys(totals);
  const { total, parts } = convertAllocation(
    ids.map((id) => cents(totals[id] ?? 0)),
    rate,
    currencyDigits(from),
    currencyDigits(to),
  );
  return { total, perPerson: Object.fromEntries(ids.map((id, i) => [id, parts[i] ?? 0])) };
}

/** "1 EUR = 1.0801 USD · ECB reference rate for 2026-12-04" */
export function describeRate(fx: FxSnapshot, from: string, to: string): string {
  const where =
    fx.source === "manual" ? "rate entered by hand" : `ECB reference rate for ${fx.asOf}`;
  return `1 ${from} = ${fx.rate} ${to} · ${where}`;
}

import type { FxSnapshot, OriginalAmount } from "@billsplit/contracts";
import { normalizeRate } from "@billsplit/split-engine";
import { FxUnavailableError, FxUnsupportedError, type FxRates } from "../fx.js";
import { ApiError, badRequest } from "./errors.js";

/** The ECB reference series starts on this day. */
export const FIRST_RATE_DAY = "1999-01-04";

/** An amount entered in another currency, with the rate that converts it to the group's. */
export interface ForeignCurrency {
  currency: string;
  snapshot: FxSnapshot;
}

/**
 * Decide how an amount entered in `currency` converts into the group's currency.
 *
 * - The group's own currency: no conversion (null).
 * - A rate typed in by hand: used as is (`manual`, dated `day`).
 * - Same currency as the version being edited: its snapshot is reused, so editing a description
 *   or a split never moves a balance because the market did.
 * - Otherwise the reference rate for `day` (cached per day).
 *
 * @throws ApiError 400 for a manual rate on a group-currency amount, 422 when the source does
 *   not publish the currency, 503 when it is unreachable (the client may then send a rate).
 */
export async function resolveCurrency(
  fx: FxRates,
  args: {
    groupCurrency: string;
    currency: string;
    fxRate?: string | undefined;
    day: string;
    previous?: ForeignCurrency | null;
  },
): Promise<ForeignCurrency | null> {
  const { groupCurrency, currency } = args;
  if (currency === groupCurrency) {
    if (args.fxRate !== undefined)
      throw badRequest(`No rate is needed for an amount in ${groupCurrency}`);
    return null;
  }
  if (args.fxRate !== undefined) {
    return {
      currency,
      snapshot: { rate: normalizeRate(args.fxRate), source: "manual", asOf: args.day },
    };
  }
  if (args.previous?.currency === currency) return args.previous;
  if (args.day < FIRST_RATE_DAY)
    throw new ApiError(
      422,
      `Reference rates start on ${FIRST_RATE_DAY}. Enter the rate by hand for older bills.`,
      { code: "fx_unsupported" },
    );
  try {
    return { currency, snapshot: await fx.snapshot(currency, groupCurrency, args.day) };
  } catch (err) {
    throw fxError(err);
  }
}

/** Map provider failures onto API answers the client can act on. */
export function fxError(err: unknown): unknown {
  if (err instanceof FxUnsupportedError)
    return new ApiError(
      422,
      `There is no reference rate for ${err.base} to ${err.quote}. Enter the rate by hand.`,
      { code: "fx_unsupported" },
    );
  if (err instanceof FxUnavailableError)
    return new ApiError(
      503,
      "Exchange rates are unavailable right now. Try again shortly, or enter the rate by hand.",
      { code: "fx_unavailable" },
    );
  return err;
}

interface FxColumns {
  originalCurrency: string | null;
  fxRate: string | null;
  fxSource: string | null;
  fxAsOf: string | null;
}

/** Columns to store for a conversion (all null when there was none). */
export function fxColumns(foreign: ForeignCurrency | null): FxColumns {
  return {
    originalCurrency: foreign?.currency ?? null,
    fxRate: foreign?.snapshot.rate ?? null,
    fxSource: foreign?.snapshot.source ?? null,
    fxAsOf: foreign?.snapshot.asOf ?? null,
  };
}

/** Read a stored conversion back (null when the row was in the group's currency). */
export function foreignOf(row: FxColumns): ForeignCurrency | null {
  if (!row.originalCurrency || !row.fxRate) return null;
  return {
    currency: row.originalCurrency,
    snapshot: {
      // numeric(24,12) comes back zero-padded ("1.080000000000"); canonicalise it.
      rate: normalizeRate(row.fxRate),
      source: row.fxSource === "manual" ? "manual" : "ecb",
      asOf: row.fxAsOf ?? "1970-01-01",
    },
  };
}

/** The API's `original` and `fx` fields for a stored row. */
export function originalAndFx(
  row: FxColumns,
  originalCents: number | null,
): { original: OriginalAmount | null; fx: FxSnapshot | null } {
  const foreign = foreignOf(row);
  if (!foreign || originalCents === null) return { original: null, fx: null };
  return {
    original: { currency: foreign.currency, amountCents: originalCents },
    fx: foreign.snapshot,
  };
}

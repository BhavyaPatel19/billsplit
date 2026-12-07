import { SplitError } from "./errors.js";
import { cents, type Cents } from "./money.js";

/**
 * An exchange rate as an exact decimal string: units of the target currency per one unit of
 * the source currency (`"1.0825"` means 1 EUR = 1.0825 USD).
 *
 * Rates are strings, never floats, so a stored snapshot converts to exactly the same cents
 * every time it is replayed. At most {@link RATE_MAX_DIGITS} digits on each side of the point.
 */
export type FxRate = string;

/** Most digits allowed before and after the decimal point of a {@link FxRate}. */
export const RATE_MAX_DIGITS = 12;

const RATE_RE = new RegExp(`^(\\d{1,${RATE_MAX_DIGITS}})(?:\\.(\\d{1,${RATE_MAX_DIGITS}}))?$`);

interface ParsedRate {
  /** The rate's digits as an integer: `"1.0825"` is 10825n. */
  numerator: bigint;
  /** Power of ten the numerator is divided by: 4 for `"1.0825"`. */
  scale: number;
}

/**
 * Validate a decimal rate string and split it into an integer numerator and a power-of-ten
 * scale, so conversions can run in exact integer arithmetic.
 *
 * @throws {SplitError} `INVALID_RATE` unless the rate is a plain positive decimal with at most
 *   {@link RATE_MAX_DIGITS} digits on each side of the point.
 */
export function parseRate(rate: FxRate): ParsedRate {
  const match = RATE_RE.exec(rate);
  if (!match) {
    throw new SplitError("INVALID_RATE", `Expected a plain positive decimal rate, got "${rate}"`);
  }
  const [, whole = "", fraction = ""] = match;
  const numerator = BigInt(whole + fraction);
  if (numerator === 0n) {
    throw new SplitError("INVALID_RATE", "An exchange rate must be greater than zero");
  }
  return { numerator, scale: fraction.length };
}

/**
 * Turn a rate from an external source (a JSON number such as `1.0825`) into a canonical
 * {@link FxRate}: fixed-point, rounded to {@link RATE_MAX_DIGITS} decimals, trailing zeros
 * removed. Strings are validated and canonicalised the same way.
 *
 * @throws {SplitError} `INVALID_RATE` for NaN, infinities, zero, negatives, values too large
 *   for the format, or values that round to zero.
 */
export function normalizeRate(rate: number | string): FxRate {
  let text: string;
  if (typeof rate === "number") {
    if (!Number.isFinite(rate) || rate <= 0 || rate >= 10 ** RATE_MAX_DIGITS) {
      throw new SplitError("INVALID_RATE", `Expected a positive finite rate, got ${rate}`);
    }
    text = rate.toFixed(RATE_MAX_DIGITS);
  } else {
    text = rate.trim();
  }
  const { numerator, scale } = parseRate(text);
  const digits = numerator.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Floor division and non-negative remainder for bigints (BigInt `/` truncates toward zero). */
function floorDiv(n: bigint, d: bigint): { q: bigint; r: bigint } {
  let q = n / d;
  if (n % d !== 0n && n < 0n) q -= 1n;
  return { q, r: n - q * d };
}

/** Round n/d to the nearest integer, halves away from zero (d > 0). */
function roundHalfAway(n: bigint, d: bigint): bigint {
  const magnitude = n < 0n ? -n : n;
  const rounded = (2n * magnitude + d) / (2n * d);
  return n < 0n ? -rounded : rounded;
}

function toCents(value: bigint): Cents {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new SplitError("INVALID_CENTS", `Converted amount ${value} is out of range`);
  }
  return cents(Number(value));
}

function checkDigits(digits: number): bigint {
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) {
    throw new SplitError("INVALID_CENTS", `Expected 0-4 minor-unit digits, got ${digits}`);
  }
  return 10n ** BigInt(digits);
}

/** The exact converted value of one amount, as a fraction over a shared denominator. */
function scaled(rate: FxRate, fromDigits: number, toDigits: number) {
  const { numerator, scale } = parseRate(rate);
  const fromUnit = checkDigits(fromDigits);
  const toUnit = checkDigits(toDigits);
  return {
    numerator: (amount: Cents) => BigInt(cents(amount)) * numerator * toUnit,
    denominator: 10n ** BigInt(scale) * fromUnit,
  };
}

/**
 * Convert one amount between currencies, rounding to the nearest minor unit (halves away from
 * zero). The arithmetic is exact: no float ever touches the amount.
 *
 * @param amount     Minor units of the source currency.
 * @param rate       Target units per source unit.
 * @param fromDigits Minor-unit digits of the source currency (2 for EUR, 0 for JPY).
 * @param toDigits   Minor-unit digits of the target currency.
 * @throws {SplitError} `INVALID_RATE` for a malformed rate; `INVALID_CENTS` for a non-integer
 *   amount, bad digit counts, or a result beyond the safe-integer range.
 *
 * @example
 * ```ts
 * convertCents(cents(1000), "1.0825", 2, 2); // 1083 (10.00 EUR -> 10.83 USD; 10.825 rounds up)
 * convertCents(cents(1000), "160.5", 2, 0); // 1605 (10.00 USD -> 1,605 JPY)
 * ```
 */
export function convertCents(
  amount: Cents,
  rate: FxRate,
  fromDigits: number,
  toDigits: number,
): Cents {
  const s = scaled(rate, fromDigits, toDigits);
  return toCents(roundHalfAway(s.numerator(amount), s.denominator));
}

/**
 * Convert a list of amounts that must keep adding up after conversion, such as each person's
 * share of a bill.
 *
 * The total is converted once (`total` equals `convertCents(sum(amounts))`), then handed out
 * with largest-remainder rounding: every part is the floor or the ceiling of its exact
 * converted value, the leftover minor units go to the largest remainders (lowest index first
 * on ties), and `parts` sums exactly to `total`. Negative amounts (a discount larger than
 * someone's items) are handled too.
 *
 * @throws {SplitError} as {@link convertCents}.
 *
 * @example
 * ```ts
 * // 10.00 EUR split three ways (3.34 / 3.33 / 3.33) at 1.0825
 * convertAllocation([cents(334), cents(333), cents(333)], "1.0825", 2, 2);
 * // { total: 1083, parts: [362, 361, 360] }
 * ```
 */
export function convertAllocation(
  amounts: readonly Cents[],
  rate: FxRate,
  fromDigits: number,
  toDigits: number,
): { total: Cents; parts: Cents[] } {
  const s = scaled(rate, fromDigits, toDigits);
  const exact = amounts.map((a) => s.numerator(a));
  const total = roundHalfAway(
    exact.reduce((sum, n) => sum + n, 0n),
    s.denominator,
  );

  const floors = exact.map((n) => floorDiv(n, s.denominator));
  const allocated = floors.reduce((sum, f) => sum + f.q, 0n);
  // 0 <= leftover <= amounts.length: the floors lose less than one unit each, and rounding the
  // total moves it by at most half a unit.
  const leftover = Number(total - allocated);
  const order = floors
    .map((f, i) => ({ r: f.r, i }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const parts = floors.map((f) => f.q);
  for (const { i } of order.slice(0, leftover)) parts[i] = (parts[i] ?? 0n) + 1n;

  return { total: toCents(total), parts: parts.map(toCents) };
}

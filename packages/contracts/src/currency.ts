import { z } from "zod";

/**
 * Active ISO 4217 currency codes (circulating currencies; funds, metals and testing codes such
 * as XAU and XTS are left out). A fixed list, so a typo like "USX" is refused at the edge
 * instead of reaching Intl, the database or the FX source.
 */
export const ISO_CURRENCIES = [
  "AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN",
  "BAM", "BBD", "BDT", "BGN", "BHD", "BIF", "BMD", "BND", "BOB", "BRL",
  "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY",
  "COP", "CRC", "CUP", "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP",
  "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD",
  "GNF", "GTQ", "GYD", "HKD", "HNL", "HTG", "HUF", "IDR", "ILS", "INR",
  "IQD", "IRR", "ISK", "JMD", "JOD", "JPY", "KES", "KGS", "KHR", "KMF",
  "KPW", "KRW", "KWD", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD", "LSL",
  "LYD", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU", "MUR",
  "MVR", "MWK", "MXN", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK", "NPR",
  "NZD", "OMR", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "PYG", "QAR",
  "RON", "RSD", "RUB", "RWF", "SAR", "SBD", "SCR", "SDG", "SEK", "SGD",
  "SHP", "SLE", "SOS", "SRD", "SSP", "STN", "SVC", "SYP", "SZL", "THB",
  "TJS", "TMT", "TND", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH", "UGX",
  "USD", "UYU", "UZS", "VES", "VND", "VUV", "WST", "XAF", "XCD", "XCG",
  "XOF", "XPF", "YER", "ZAR", "ZMW", "ZWG",
] as const; // prettier-ignore

export type CurrencyCode = (typeof ISO_CURRENCIES)[number];

const KNOWN = new Set<string>(ISO_CURRENCIES);

export const CurrencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO currency code like USD")
  .refine((code) => KNOWN.has(code), "Unknown currency code")
  .describe("ISO 4217 currency code");

/**
 * An exchange rate as an exact decimal string: units of the group's currency per one unit of
 * the expense's currency ("1.0825" means 1 EUR = 1.0825 USD). Positive, at most 12 digits on
 * each side of the point. Strings, not floats, so a stored rate replays to the same cents.
 */
export const FxRateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,12})?$/, "Use a plain decimal rate like 1.0825")
  .refine((r) => /[1-9]/.test(r), "The rate must be greater than zero")
  .describe("Group-currency units per one unit of the original currency, as a decimal string");

/** Where a rate came from: the reference-rate source, or typed in by a person. */
export const FxSourceSchema = z.enum(["ecb", "manual"]);
export type FxSource = z.infer<typeof FxSourceSchema>;

/**
 * The rate an amount was converted with, frozen when it was saved, so balances never move when
 * market rates do.
 */
export const FxSnapshotSchema = z.object({
  rate: FxRateSchema,
  source: FxSourceSchema,
  /** The day the rate is for (a reference rate's publication day; the expense date if manual). */
  asOf: z.iso.date(),
});
export type FxSnapshot = z.infer<typeof FxSnapshotSchema>;

/** An amount as it was entered, before conversion into the group's currency. */
export const OriginalAmountSchema = z.object({
  currency: CurrencySchema,
  amountCents: z.int().describe("Amount in minor units of `currency`"),
});
export type OriginalAmount = z.infer<typeof OriginalAmountSchema>;

export const FxQuoteQuerySchema = z.object({
  from: CurrencySchema,
  /** The day the rate should be for; defaults to today. Future days use today's rate. */
  on: z.iso.date().optional(),
});
export type FxQuoteQuery = z.infer<typeof FxQuoteQuerySchema>;

export const FxQuoteSchema = FxSnapshotSchema.extend({
  from: CurrencySchema,
  to: CurrencySchema,
});
export type FxQuote = z.infer<typeof FxQuoteSchema>;

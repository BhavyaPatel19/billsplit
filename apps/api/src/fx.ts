import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@billsplit/db";
import type { FxSnapshot } from "@billsplit/contracts";
import { normalizeRate, type FxRate } from "@billsplit/split-engine";
import type { Logger } from "./logger.js";

/** One reference rate: `rate` units of the quote currency per unit of the base. */
export interface ProviderRate {
  rate: FxRate;
  /** Publication day of the rate (the last business day on or before the day asked for). */
  asOf: string;
}

/** The source could not answer (down, timed out, or answered something unusable). */
export class FxUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "FxUnavailableError";
  }
}

/** The source has no rate for this pair (it only publishes some currencies). */
export class FxUnsupportedError extends Error {
  constructor(
    readonly base: string,
    readonly quote: string,
  ) {
    super(`No reference rate for ${base} to ${quote}`);
    this.name = "FxUnsupportedError";
  }
}

/**
 * A source of daily reference rates. Swappable like `OcrProvider`: Frankfurter in production,
 * a fixture in tests (which must never touch the network).
 */
export interface FxProvider {
  /** Stored with each snapshot as its source. */
  readonly source: "ecb";
  /**
   * The rate for `day` (YYYY-MM-DD, never in the future).
   *
   * @throws FxUnsupportedError when the source does not publish this pair.
   * @throws FxUnavailableError for anything else that went wrong.
   */
  rate(base: string, quote: string, day: string): Promise<ProviderRate>;
}

/**
 * European Central Bank reference rates through Frankfurter (https://frankfurter.dev): free, no
 * sign-up or key, about 30 currencies, published on business days around 16:00 CET.
 */
export class FrankfurterFxProvider implements FxProvider {
  readonly source = "ecb" as const;

  constructor(
    private readonly baseUrl: string,
    private readonly options: { timeoutMs?: number; fetch?: typeof fetch } = {},
  ) {}

  async rate(base: string, quote: string, day: string): Promise<ProviderRate> {
    const url = new URL(`${this.baseUrl.replace(/\/$/, "")}/${day}`);
    url.searchParams.set("from", base);
    url.searchParams.set("to", quote);
    let res: Response;
    try {
      res = await (this.options.fetch ?? fetch)(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5_000),
      });
    } catch (err) {
      throw new FxUnavailableError("The exchange-rate source did not answer", { cause: err });
    }
    // Frankfurter answers 404 "not found" for a currency it does not publish.
    if (res.status === 404 || res.status === 422) throw new FxUnsupportedError(base, quote);
    if (!res.ok) throw new FxUnavailableError(`The exchange-rate source answered ${res.status}`);
    const body = (await res.json().catch(() => null)) as {
      date?: unknown;
      rates?: Record<string, unknown>;
    } | null;
    const value = body?.rates?.[quote];
    const asOf = body?.date;
    if (typeof value !== "number" || typeof asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(asOf))
      throw new FxUnavailableError("The exchange-rate source answered in an unexpected format");
    try {
      return { rate: normalizeRate(value), asOf };
    } catch (err) {
      throw new FxUnavailableError("The exchange-rate source sent an unusable rate", {
        cause: err,
      });
    }
  }
}

/**
 * Fixed rates for tests and offline development. Rates are stored against EUR (like the ECB's)
 * and crossed, so any pair of listed currencies works. `down` simulates an outage.
 */
export class FixtureFxProvider implements FxProvider {
  readonly source = "ecb" as const;
  /** Units per 1 EUR. */
  readonly perEur = new Map<string, number>([
    ["EUR", 1],
    ["USD", 1.08],
    ["GBP", 0.85],
    ["JPY", 162.5],
    ["CAD", 1.5],
    ["INR", 90],
  ]);
  down = false;
  calls = 0;

  async rate(base: string, quote: string, day: string): Promise<ProviderRate> {
    this.calls += 1;
    if (this.down) throw new FxUnavailableError("The exchange-rate source did not answer");
    const b = this.perEur.get(base);
    const q = this.perEur.get(quote);
    if (b === undefined || q === undefined) throw new FxUnsupportedError(base, quote);
    // Round like the ECB publishes (5 significant digits) so cross rates stay short.
    return Promise.resolve({ rate: normalizeRate(Number((q / b).toPrecision(5))), asOf: day });
  }
}

/** Today in UTC as YYYY-MM-DD. */
const utcToday = () => new Date().toISOString().slice(0, 10);

/**
 * Daily rates with a Postgres cache: the provider is asked at most once per pair and day, so a
 * quote shown in the expense form is the one the expense is saved with, and a busy group does
 * not hammer a free public API.
 */
export class FxRates {
  constructor(
    private readonly db: Db,
    readonly provider: FxProvider,
    private readonly logger: Logger,
    private readonly today: () => string = utcToday,
  ) {}

  /**
   * The rate to convert `base` into `quote` for `day` (a future day uses today's).
   *
   * @throws FxUnsupportedError / FxUnavailableError from the provider on a cache miss.
   */
  async snapshot(base: string, quote: string, day: string): Promise<FxSnapshot> {
    const today = this.today();
    const on = day > today ? today : day;
    const cached = await this.cached(base, quote, on);
    if (cached) return cached;

    const fetched = await this.provider.rate(base, quote, on).catch((err: unknown) => {
      if (!(err instanceof FxUnsupportedError))
        this.logger.warn({ err, base, quote, on }, "fx rate lookup failed");
      throw err;
    });
    await this.db
      .insert(schema.fxRates)
      .values({
        base,
        quote,
        day: on,
        rate: fetched.rate,
        asOf: fetched.asOf,
        source: this.provider.source,
      })
      .onConflictDoNothing();
    // Read back: if two requests raced, both use whichever rate was stored first.
    return (await this.cached(base, quote, on))!;
  }

  private async cached(base: string, quote: string, day: string): Promise<FxSnapshot | null> {
    const t = schema.fxRates;
    const [row] = await this.db
      .select()
      .from(t)
      .where(and(eq(t.base, base), eq(t.quote, quote), eq(t.day, day)))
      .limit(1);
    return row ? { rate: normalizeRate(row.rate), source: "ecb", asOf: row.asOf } : null;
  }
}

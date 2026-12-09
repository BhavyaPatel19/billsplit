import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  cents,
  convertAllocation,
  convertCents,
  normalizeRate,
  parseRate,
  SplitError,
} from "../src/index.js";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof SplitError ? e.code : "not a SplitError";
  }
  return "no error";
};

describe("parseRate", () => {
  it("splits a decimal into an integer numerator and a scale", () => {
    expect(parseRate("1.0825")).toEqual({ numerator: 10825n, scale: 4 });
    expect(parseRate("160")).toEqual({ numerator: 160n, scale: 0 });
    expect(parseRate("0.000039")).toEqual({ numerator: 39n, scale: 6 });
  });

  it.each(["0", "0.000", "-1.2", "1e5", "1.", ".5", "abc", "", " 1.2", "1.1234567890123"])(
    "rejects %j",
    (rate) => {
      expect(code(() => parseRate(rate))).toBe("INVALID_RATE");
    },
  );
});

describe("normalizeRate", () => {
  it("turns JSON numbers into canonical fixed-point strings", () => {
    expect(normalizeRate(1.0825)).toBe("1.0825");
    expect(normalizeRate(160)).toBe("160");
    expect(normalizeRate(0.0000393)).toBe("0.0000393");
    expect(normalizeRate(1e-7)).toBe("0.0000001");
    expect(normalizeRate(16234.5)).toBe("16234.5");
  });

  it("canonicalises strings", () => {
    expect(normalizeRate(" 1.500 ")).toBe("1.5");
    expect(normalizeRate("007.25")).toBe("7.25");
    expect(normalizeRate("0.10")).toBe("0.1");
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e13, 1e-14])("rejects %d", (rate) => {
    expect(code(() => normalizeRate(rate))).toBe("INVALID_RATE");
  });

  it("rejects malformed strings", () => {
    expect(code(() => normalizeRate("1,5"))).toBe("INVALID_RATE");
  });
});

describe("convertCents", () => {
  it("converts and rounds halves away from zero", () => {
    expect(convertCents(cents(1000), "1.0825", 2, 2)).toBe(1083); // 10.825
    expect(convertCents(cents(-1000), "1.0825", 2, 2)).toBe(-1083);
    expect(convertCents(cents(1000), "1.0824", 2, 2)).toBe(1082); // 10.824
    expect(convertCents(cents(0), "1.5", 2, 2)).toBe(0);
  });

  it("handles currencies with different minor units", () => {
    // 10.00 USD -> JPY at 160.5 = 1605 yen
    expect(convertCents(cents(1000), "160.5", 2, 0)).toBe(1605);
    // 1605 JPY -> USD at 0.00623 = 9.99915 -> 10.00
    expect(convertCents(cents(1605), "0.00623", 0, 2)).toBe(1000);
    // 1.000 BHD -> USD at 2.6596 = 2.6596 -> 2.66
    expect(convertCents(cents(1000), "2.6596", 3, 2)).toBe(266);
  });

  it("is exact where floats are not", () => {
    // 1.005 * 100 is 100.49999999999999 in floats; exact arithmetic gives 100.5 -> 101.
    expect(convertCents(cents(100), "1.005", 2, 2)).toBe(101);
  });

  it("rejects bad digit counts and overflow", () => {
    expect(code(() => convertCents(cents(1), "1", 5, 2))).toBe("INVALID_CENTS");
    expect(code(() => convertCents(cents(1), "1", 2, -1))).toBe("INVALID_CENTS");
    expect(code(() => convertCents(cents(Number.MAX_SAFE_INTEGER), "2", 2, 2))).toBe(
      "INVALID_CENTS",
    );
    expect(code(() => convertCents(cents(-Number.MAX_SAFE_INTEGER), "2", 2, 2))).toBe(
      "INVALID_CENTS",
    );
  });
});

describe("convertAllocation", () => {
  it("converts the total once and keeps the parts summing to it", () => {
    // Exact parts 361.555, 360.4725, 360.4725 (sum 1082.5 -> 1083): floors 361, 360, 360 and
    // the two leftover cents go to the largest remainders, lowest index first.
    expect(convertAllocation([cents(334), cents(333), cents(333)], "1.0825", 2, 2)).toEqual({
      total: 1083,
      parts: [362, 361, 360],
    });
  });

  it("handles negative parts and an empty list", () => {
    const { total, parts } = convertAllocation([cents(1200), cents(-200)], "1.5", 2, 2);
    expect(total).toBe(1500);
    expect(parts).toEqual([1800, -300]);
    expect(convertAllocation([], "1.5", 2, 2)).toEqual({ total: 0, parts: [] });
  });

  const amounts = fc.array(fc.integer({ min: -1_000_000, max: 10_000_000 }), {
    minLength: 1,
    maxLength: 20,
  });
  const rate = fc
    .tuple(fc.integer({ min: 0, max: 99_999 }), fc.integer({ min: 1, max: 999_999 }))
    .map(([whole, fraction]) => `${whole}.${String(fraction).padStart(6, "0")}`);
  const digits = fc.constantFrom(0, 2, 3);

  it("total equals converting the sum, and parts sum exactly to the total", () => {
    fc.assert(
      fc.property(amounts, rate, digits, digits, (xs, r, from, to) => {
        const input = xs.map((x) => cents(x));
        const { total, parts } = convertAllocation(input, r, from, to);
        const sum = input.reduce((s, x) => s + x, 0);
        expect(total).toBe(convertCents(cents(sum), r, from, to));
        expect(parts.reduce((s, x) => s + x, 0)).toBe(total);
      }),
    );
  });

  it("each part is within one minor unit of its own conversion", () => {
    fc.assert(
      fc.property(amounts, rate, digits, digits, (xs, r, from, to) => {
        const input = xs.map((x) => cents(x));
        const { parts } = convertAllocation(input, r, from, to);
        parts.forEach((p, i) => {
          expect(Math.abs(p - convertCents(input[i]!, r, from, to))).toBeLessThanOrEqual(1);
        });
      }),
    );
  });
});

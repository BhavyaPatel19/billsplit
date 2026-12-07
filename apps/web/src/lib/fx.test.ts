import { describe, expect, it } from "vitest";
import { currencyOptions, describeRate, isCurrency, parseRate, previewConversion } from "./fx";

describe("isCurrency / currencyOptions", () => {
  it("accepts only ISO 4217 codes", () => {
    expect(isCurrency("EUR")).toBe(true);
    expect(isCurrency("eur")).toBe(false);
    expect(isCurrency("XYZ")).toBe(false);
    expect(isCurrency(null)).toBe(false);
  });

  it("puts the group's currency first without repeating it", () => {
    const options = currencyOptions("USD");
    expect(options[0]).toBe("USD");
    expect(options.filter((c) => c === "USD")).toHaveLength(1);
    expect(options).toContain("EUR");
  });
});

describe("parseRate", () => {
  it("canonicalises a typed rate and refuses anything else", () => {
    expect(parseRate(" 1.0800 ")).toBe("1.08");
    expect(parseRate("0")).toBeNull();
    expect(parseRate("-1")).toBeNull();
    expect(parseRate("1,08")).toBeNull();
    expect(parseRate("")).toBeNull();
  });
});

describe("previewConversion", () => {
  it("matches what the API stores: total converted once, shares summing to it", () => {
    const preview = previewConversion({ a: 3334, b: 3333, c: 3333 }, "1.08", "EUR", "USD");
    expect(preview).toEqual({ total: 10800, perPerson: { a: 3601, b: 3600, c: 3599 } });
  });

  it("handles currencies without minor units", () => {
    expect(previewConversion({ a: 500, b: 500 }, "0.0073846", "JPY", "USD")).toEqual({
      total: 738,
      perPerson: { a: 369, b: 369 },
    });
  });
});

describe("describeRate", () => {
  it("says where the rate came from", () => {
    expect(describeRate({ rate: "1.08", source: "ecb", asOf: "2026-11-08" }, "EUR", "USD")).toBe(
      "1 EUR = 1.08 USD · ECB reference rate for 2026-11-08",
    );
    expect(describeRate({ rate: "1.1", source: "manual", asOf: "2026-11-08" }, "EUR", "USD")).toBe(
      "1 EUR = 1.1 USD · rate entered by hand",
    );
  });
});

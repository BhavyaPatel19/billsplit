import { describe, expect, it } from "vitest";
import { EXPENSE_CATEGORIES } from "@billsplit/contracts";
import {
  CATEGORY_OPTIONS,
  insightRange,
  isIsoDate,
  monthLabel,
  monthSpan,
  monthsBack,
} from "./insights";

describe("categories", () => {
  it("labels every category, Other last", () => {
    expect(CATEGORY_OPTIONS.map((o) => o.value)).toEqual([...EXPENSE_CATEGORIES]);
    expect(CATEGORY_OPTIONS.at(-1)).toEqual({ value: "other", label: "Other" });
  });

  it("labels months in UTC and passes odd values through", () => {
    expect(monthLabel("2026-01")).toBe("Jan 2026");
    expect(monthLabel("2026-13")).toBe("2026-13");
    expect(monthSpan("2025-11", "2026-02")).toBe(4);
  });
});

describe("insightRange", () => {
  const now = "2026-12";
  it("defaults to this month, and one bound means that month", () => {
    expect(insightRange(undefined, undefined, now, 36)).toEqual({ from: now, to: now });
    expect(insightRange("2026-03", undefined, now, 36)).toEqual({ from: "2026-03", to: "2026-03" });
    expect(insightRange(undefined, "2026-05", now, 36)).toEqual({ from: "2026-05", to: "2026-05" });
  });

  it("drops malformed values, swaps a reversed range and caps its length", () => {
    expect(insightRange("2026-13", "nope", now, 36)).toEqual({ from: now, to: now });
    expect(insightRange("2026-09", "2026-01", now, 36)).toEqual({ from: "2026-01", to: "2026-09" });
    expect(insightRange("2020-01", "2026-11", now, 36)).toEqual({ from: "2023-12", to: "2026-11" });
    expect(monthSpan("2023-12", "2026-11")).toBe(36);
  });
});

describe("isIsoDate", () => {
  it("accepts real dates only", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2024-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2026-99-99", "2026-1-01", "nope", "", undefined]) {
      expect(isIsoDate(bad)).toBe(false);
    }
  });
});

describe("monthsBack", () => {
  it("steps back across year boundaries and leaves bad input alone", () => {
    expect(monthsBack("2026-02", 3)).toBe("2025-11");
    expect(monthsBack("2026-12", 5)).toBe("2026-07");
    expect(monthsBack("2026-06", 0)).toBe("2026-06");
    expect(monthsBack("nope", 2)).toBe("nope");
  });
});

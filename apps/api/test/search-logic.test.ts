import { describe, expect, it } from "vitest";
import { buildInsights, monthsBetween, nextMonth } from "../src/lib/insights.js";
import { matchingNames, searchTerms, toPrefixTsquery } from "../src/lib/search.js";

describe("search terms", () => {
  it("keeps lowercased letter and digit runs, deduplicated and capped", () => {
    expect(searchTerms("  Trader JOE'S  trader ")).toEqual(["trader", "joe", "s"]);
    expect(searchTerms("Café Crème 2%")).toEqual(["café", "crème", "2"]);
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
    expect(searchTerms("& | ! :* ()")).toEqual([]);
    expect(searchTerms(undefined)).toEqual([]);
  });

  it("builds an all-words prefix tsquery", () => {
    expect(toPrefixTsquery(["pizza", "garlic"])).toBe("pizza:* & garlic:*");
  });

  it("reports which names contain a word starting with a term", () => {
    expect(matchingNames(["Organic bananas", "Oat milk", 3], ["banan"])).toEqual([
      "Organic bananas",
    ]);
    expect(matchingNames(["Oat milk"], [])).toEqual([]);
  });
});

describe("insights", () => {
  it("walks months across a year end", () => {
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(monthsBetween("2026-11", "2027-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });

  it("folds merged placeholders into the person they became and names unknown ids", () => {
    const r = buildInsights({
      currency: "USD",
      from: "2026-11",
      to: "2026-11",
      people: [
        { id: "a", name: "Ana" },
        { id: "b", name: "Bo" },
      ],
      shares: [
        {
          month: "2026-11",
          category: "dining",
          participantId: "a",
          shareCents: 100,
          paidCents: 300,
        },
        {
          month: "2026-11",
          category: "dining",
          participantId: "ghost",
          shareCents: 100,
          paidCents: 0,
        },
        {
          month: "2026-11",
          category: "dining",
          participantId: "gone",
          shareCents: 100,
          paidCents: 0,
        },
      ],
      bills: [{ month: "2026-11", category: "dining", count: 1, totalCents: 300 }],
      resolve: (id) => (id === "ghost" ? "b" : id),
    });
    expect(r.people).toEqual([
      { participantId: "a", name: "Ana", shareCents: 100, paidCents: 300 },
      { participantId: "b", name: "Bo", shareCents: 100, paidCents: 0 },
      { participantId: "gone", name: "Former member", shareCents: 100, paidCents: 0 },
    ]);
    expect(r.categories).toEqual([{ category: "dining", totalCents: 300, count: 1 }]);
  });
});

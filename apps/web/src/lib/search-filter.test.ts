import { describe, expect, it } from "vitest";
import { filterHits, parseCategory } from "./search-filter";

const HITS = [
  { id: "1", description: "Olive oil Target", category: "groceries" as const },
  { id: "2", description: "Target Eggs", category: "groceries" as const },
  { id: "3", description: "USC Target", category: "groceries" as const },
  { id: "4", description: "Target 18-08-26", category: "other" as const },
  { id: "5", description: "Target(water filters)", category: "other" as const },
];

describe("filterHits", () => {
  it("offers every kind and category present, busiest first", () => {
    const r = filterHits(HITS, {});
    expect(r.kinds).toEqual([
      { value: "grocery-store", count: 2 },
      { value: "cleaning", count: 1 },
      { value: "cooking-oil", count: 1 },
      { value: "eggs", count: 1 },
    ]);
    expect(r.categories).toEqual([
      { value: "groceries", count: 3 },
      { value: "other", count: 2 },
    ]);
    expect(r.visible).toHaveLength(5);
  });

  it("filters by kind, and category counts follow", () => {
    const r = filterHits(HITS, { kind: "grocery-store" });
    expect(r.visible.map((h) => h.id)).toEqual(["3", "4"]);
    expect(r.categories).toEqual([
      { value: "groceries", count: 1 },
      { value: "other", count: 1 },
    ]);
  });

  it("filters by category, and kind counts follow", () => {
    const r = filterHits(HITS, { category: "other" });
    expect(r.visible.map((h) => h.id)).toEqual(["4", "5"]);
    expect(r.kinds.map((k) => k.value)).toEqual(["cleaning", "grocery-store"]);
  });

  it("combines both, and drops a kind the category doesn't have", () => {
    expect(filterHits(HITS, { kind: "eggs", category: "groceries" }).visible).toHaveLength(1);
    const r = filterHits(HITS, { kind: "eggs", category: "other" });
    expect(r.kind).toBeNull();
    expect(r.visible).toHaveLength(2);
  });
});

describe("parseCategory", () => {
  it("accepts only known categories", () => {
    expect(parseCategory("rent")).toBe("rent");
    expect(parseCategory("Rent")).toBeNull();
    expect(parseCategory(["rent"])).toBeNull();
    expect(parseCategory(undefined)).toBeNull();
  });
});

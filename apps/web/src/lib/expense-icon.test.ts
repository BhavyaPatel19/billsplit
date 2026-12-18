import { describe, expect, it } from "vitest";
import { ICON_EMOJI, iconFor, normalise } from "./expense-icon";

describe("normalise", () => {
  it("lower-cases, drops accents and punctuation, and squashes stretched letters", () => {
    expect(normalise("Coooookieeess!!")).toBe("cokies");
    expect(normalise("Café  Crème")).toBe("cafe creme");
    expect(normalise("Trader Joe's ×2")).toBe("trader joes 2");
    expect(normalise("Olive-oil/Target")).toBe("olive oil target");
  });
});

/** Bill names from real shared households (people's names taken out), and the icon each should get. */
const CASES: [description: string, key: string][] = [
  ["Olive oil Target", "cooking-oil"],
  ["Ghee", "cooking-oil"],
  ["Coffaa", "coffee"],
  ["Paratha+starbucks", "coffee"],
  ["Starbucks falafel", "coffee"],
  ["Pijo", "pizza"],
  ["Pizza claremont", "pizza"],
  ["12am Pizza", "pizza"],
  ["Cpk pizzaa", "pizza"],
  ["Dominoz HK", "pizza"],
  ["Butter-c-pizza", "pizza"],
  ["Ice-cream Cake", "dessert"],
  ["Icecream", "dessert"],
  ["Ben & jerry, cream cheese", "dessert"],
  ["Waffle somi somi", "dessert"],
  ["M&M", "dessert"],
  ["Coooooooookieeess", "snacks"],
  ["Cooookkkiiieesss", "snacks"],
  ["Chips ahoy", "snacks"],
  ["Lays-Chips-ralphs", "snacks"],
  ["Insomnia", "snacks"],
  ["Cokeeee", "drinks"],
  ["Celsius", "drinks"],
  ["Lemonade", "drinks"],
  ["Burgers in n out", "meal"],
  ["Tacobell partyyy 🕺🕺", "meal"],
  ["Taco bell", "meal"],
  ["Dosa samaso", "meal"],
  ["Roti and naan", "meal"],
  ["Rotlu", "meal"],
  ["Chow mein", "meal"],
  ["Subway", "meal"],
  ["Dennys", "meal"],
  ["Eggs ralphs", "eggs"],
  ["Target Eggs", "eggs"],
  ["Milk", "dairy"],
  ["Dahi for dahi tikhari", "dairy"],
  ["Paneer", "dairy"],
  ["Bread & mushroom", "bakery"],
  ["Gspot.bread", "bakery"],
  ["Bagels banana", "bakery"],
  ["Veggies-traders.", "produce"],
  ["Bell pepers", "produce"],
  ["Bhindi", "produce"],
  ["Oranges and Tomatos", "produce"],
  ["Way to airport 8th", "flight"],
  ["Gas", "fuel"],
  ["Waymoooooohh", "ride"],
  ["Waymo to Santa Monika", "ride"],
  ["Cab fro. Grifuth to Lorenzo", "ride"],
  ["Swiffer", "cleaning"],
  ["Microfiber + scrubber", "cleaning"],
  ["Brita and clorax", "cleaning"],
  ["Target(water filters)", "cleaning"],
  ["Dollar tree house items", "cleaning"],
  ["Lamp room B", "furniture"],
  ["Shoerack", "furniture"],
  ["Room A common", "rent"],
  ["Houseeeee", "rent"],
  ["Trader Joe's 23rd Aug", "grocery-store"],
  ["Traders joes ( T + M + B)", "grocery-store"],
  ["Tj 4/10/26", "grocery-store"],
  ["Cotsco run 2", "grocery-store"],
  ["Costco common 3", "grocery-store"],
  ["Walmart(Swiffer and drying tray)", "cleaning"],
  ["Indian grocery", "grocery-store"],
  ["Wee groceries", "grocery-store"],
  ["Like 3-4 weeks of groceries", "grocery-store"],
  ["Amazon", "online"],
  ["Medical", "medical"],
  ["Ballooooooonnnn", "gift"],
  ["Joshua tree entrance", "tickets"],
  ["Garba", "tickets"],
  ["Haircut+blaze", "haircut"],
  ["Target books and pens", "stationery"],
  ["Earbuds", "electronics"],
];

describe("iconFor", () => {
  it.each(CASES)("%s → %s", (description, key) => {
    expect(iconFor(description).key).toBe(key);
  });

  it("matches whole words only", () => {
    // "oil" inside "toilet", "gas" inside "vegas", "cab" inside "cabbage".
    expect(iconFor("Toilet paper", "other").key).toBe("receipt");
    expect(iconFor("Vegas trip", "other").key).toBe("receipt");
    expect(iconFor("Cabbage", "groceries").key).toBe("groceries");
  });

  it("falls back to the category, then to a receipt", () => {
    expect(iconFor("Income tax", "other").key).toBe("receipt");
    expect(iconFor("Settle all balances").key).toBe("receipt");
    expect(iconFor("Liquid courage", "groceries").key).toBe("groceries");
    expect(iconFor("Something", "transport").key).toBe("ride");
    expect(iconFor("", "dining").key).toBe("meal");
    expect(iconFor("   ", null).key).toBe("receipt");
  });

  it("returns a drawable icon and a tone for every match", () => {
    for (const [description] of CASES) {
      const info = iconFor(description);
      expect(info.Icon).toBeTruthy();
      expect(info.tone).toMatch(/^(groceries|rent|utilities|dining|transport|other)$/);
    }
  });

  it("has an emoji for every key it can return", () => {
    const keys = new Set(CASES.map(([, key]) => key));
    for (const c of ["groceries", "rent", "utilities", "dining", "transport", "other"] as const) {
      keys.add(iconFor("", c).key);
    }
    for (const key of keys) expect(ICON_EMOJI[key], key).toBeTruthy();
  });
});

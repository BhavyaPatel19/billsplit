import type { ExpenseCategory } from "@billsplit/contracts";
import {
  Armchair,
  BookOpen,
  Car,
  Carrot,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Droplet,
  Egg,
  Fuel,
  Gift,
  Headphones,
  House,
  IceCreamCone,
  type LucideIcon,
  Milk,
  Package,
  Pill,
  Pizza,
  Plane,
  Receipt,
  Scissors,
  ShoppingBasket,
  ShoppingCart,
  SprayCan,
  Ticket,
  UtensilsCrossed,
  Wifi,
  Zap,
} from "lucide-react";

/** What an expense looks like in a list: a stable key, its icon and the category colour it borrows. */
export interface ExpenseIconInfo {
  key: string;
  Icon: LucideIcon;
  /** The category whose colour tints the icon's square. */
  tone: ExpenseCategory;
}

interface Rule extends ExpenseIconInfo {
  /** Words or phrases, matched as whole words after normalising (see `normalise`). */
  words: string[];
}

/**
 * Checked in order; the first rule with a matching word wins. Specific things come before the
 * stores that sell them, so "Olive oil Target" is cooking oil and not a Target run, and
 * household things come before food, so "Target(water filters)" is cleaning and not a drink.
 */
const RULES: Rule[] = [
  { key: "cooking-oil", Icon: Droplet, tone: "groceries", words: ["oil", "olive", "ghee"] },
  {
    key: "cleaning",
    Icon: SprayCan,
    tone: "other",
    words: [
      "swiffer",
      "dettol",
      "clorax",
      "clorox",
      "scrub daddy",
      "scrubber",
      "microfiber",
      "mop",
      "rinse aid",
      "filter",
      "filters",
      "brita",
      "vacuum",
      "detergent",
      "laundry",
      "fly killer",
      "dish soap",
      "house items",
      "houseitems",
    ],
  },
  {
    key: "furniture",
    Icon: Armchair,
    tone: "other",
    words: ["lamp", "shoerack", "sofa", "chair", "desk", "bidet", "hangers", "containers"],
  },
  {
    key: "stationery",
    Icon: BookOpen,
    tone: "other",
    words: ["pens", "books", "print", "notebook"],
  },
  {
    key: "electronics",
    Icon: Headphones,
    tone: "other",
    words: ["earbuds", "headphones", "charger", "phone", "cable"],
  },
  { key: "medical", Icon: Pill, tone: "other", words: ["medical", "pharmacy", "medicine", "cvs"] },
  { key: "haircut", Icon: Scissors, tone: "other", words: ["haircut", "salon", "barber"] },
  {
    key: "coffee",
    Icon: Coffee,
    tone: "dining",
    words: ["coffee", "coffaa", "starbucks", "sb", "illy", "cafe", "latte", "chai", "boba"],
  },
  {
    key: "pizza",
    Icon: Pizza,
    tone: "dining",
    words: ["pizza", "pijo", "dominos", "dominoz", "cpk", "red baron"],
  },
  {
    key: "dessert",
    Icon: IceCreamCone,
    tone: "dining",
    words: [
      "ice cream",
      "icecream",
      "ice-cream",
      "nutella",
      "waffle",
      "somi",
      "ben jerry",
      "cake",
      "muffin",
      "chocolate",
      "m m",
      "dessert",
      "donut",
    ],
  },
  {
    key: "snacks",
    Icon: Cookie,
    tone: "groceries",
    words: [
      "cookie",
      "cookies",
      "chips",
      "lays",
      "cheetos",
      "goldfish",
      "popcorn",
      "chips ahoy",
      "nachos",
      "snacks",
      "guac",
      "insomnia",
    ],
  },
  {
    key: "drinks",
    Icon: CupSoda,
    tone: "groceries",
    words: [
      "soda",
      "coke",
      "coldrink",
      "lemonade",
      "juice",
      "celsius",
      "monster",
      "water",
      "drinks",
    ],
  },
  {
    key: "meal",
    Icon: UtensilsCrossed,
    tone: "dining",
    words: [
      "lunch",
      "dinner",
      "breakfast",
      "brunch",
      "restaurant",
      "food",
      "burger",
      "burgers",
      "taco",
      "tacobell",
      "taco bell",
      "chipotle",
      "chipotlu",
      "subway",
      "sandwich",
      "falafel",
      "falafal",
      "dosa",
      "samosa",
      "samaso",
      "paratha",
      "parathas",
      "roti",
      "rotis",
      "rotlu",
      "naan",
      "ramen",
      "chow mein",
      "noodles",
      "fries",
      "in n out",
      "dennys",
      "jamanvar",
      "dabeli",
      "pav",
      "paav",
      "manchurian",
      "manchurain",
      "bharta",
      "soup",
      "hashbrown",
      "kitchen",
      "sushi",
      "curry",
      "biryani",
    ],
  },
  { key: "eggs", Icon: Egg, tone: "groceries", words: ["egg", "eggs"] },
  {
    key: "dairy",
    Icon: Milk,
    tone: "groceries",
    words: [
      "milk",
      "yogurt",
      "yoghurt",
      "dahi",
      "paneer",
      "butter",
      "cheese",
      "cream cheese",
      "queso",
    ],
  },
  {
    key: "bakery",
    Icon: Croissant,
    tone: "groceries",
    words: ["bread", "bagel", "bagels", "croissant", "tortilla", "bakery"],
  },
  {
    key: "produce",
    Icon: Carrot,
    tone: "groceries",
    words: [
      "veggies",
      "vegetables",
      "banana",
      "bananas",
      "carrot",
      "carrots",
      "onion",
      "onions",
      "tomato",
      "tomatos",
      "tomatoes",
      "bell pepper",
      "bell peppers",
      "bell pepers",
      "capsicum",
      "capsicums",
      "mushroom",
      "mushrooms",
      "bhindi",
      "fruit",
      "fruits",
      "orange",
      "oranges",
      "avocado",
      "avocados",
      "avacados",
      "corn",
      "apple",
      "apples",
    ],
  },
  {
    key: "flight",
    Icon: Plane,
    tone: "transport",
    words: ["flight", "flights", "airline", "airport", "plane"],
  },
  { key: "fuel", Icon: Fuel, tone: "transport", words: ["gas", "fuel", "petrol", "diesel"] },
  {
    key: "ride",
    Icon: Car,
    tone: "transport",
    words: ["uber", "lyft", "waymo", "cab", "taxi", "parking", "toll", "car"],
  },
  {
    key: "utilities",
    Icon: Zap,
    tone: "utilities",
    words: ["electric", "electricity", "power", "water bill", "utilities", "utility"],
  },
  { key: "internet", Icon: Wifi, tone: "utilities", words: ["wifi", "internet", "broadband"] },
  {
    key: "rent",
    Icon: House,
    tone: "rent",
    words: ["rent", "room", "lease", "house", "airbnb", "hotel", "deposit"],
  },
  {
    key: "grocery-store",
    Icon: ShoppingCart,
    tone: "groceries",
    words: [
      "trader joe",
      "trader joes",
      "traders joe",
      "traders joes",
      "tj",
      "costco",
      "cotsco",
      "target",
      "walmart",
      "ralphs",
      "wee",
      "indian store",
      "indian grocery",
      "grocery",
      "groceries",
      "dollar tree",
      "aldi",
      "whole foods",
      "safeway",
      "pioneer",
      "samagri",
    ],
  },
  { key: "online", Icon: Package, tone: "other", words: ["amazon", "order", "delivery"] },
  { key: "gift", Icon: Gift, tone: "other", words: ["gift", "gifts", "balloon", "party"] },
  {
    key: "tickets",
    Icon: Ticket,
    tone: "other",
    words: ["ticket", "tickets", "movie", "movies", "netflix", "entrance", "concert", "garba"],
  },
];

const BY_CATEGORY: Record<ExpenseCategory, ExpenseIconInfo> = {
  groceries: { key: "groceries", Icon: ShoppingBasket, tone: "groceries" },
  rent: { key: "rent", Icon: House, tone: "rent" },
  utilities: { key: "utilities", Icon: Zap, tone: "utilities" },
  dining: { key: "meal", Icon: UtensilsCrossed, tone: "dining" },
  transport: { key: "ride", Icon: Car, tone: "transport" },
  other: { key: "receipt", Icon: Receipt, tone: "other" },
};

/**
 * Lower case, accents and punctuation gone, and every run of a repeated letter squashed to one,
 * so "Coooookieeess", "Pizzaa" and "Waymoooh" meet their keywords halfway ("cokies", "piza").
 */
export function normalise(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/'s\b/g, "s")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

/** Keywords normalised once, longest first inside each rule, as ` word ` for whole-word search. */
const MATCHERS = RULES.map((rule) => ({
  info: { key: rule.key, Icon: rule.Icon, tone: rule.tone } satisfies ExpenseIconInfo,
  needles: rule.words.map((w) => ` ${normalise(w)} `),
}));

/** Stretched endings ("Waymoooh", "tacooo") still count when the word starts with a keyword. */
const STRETCH = /^(.+?)h*$/;

/**
 * The icon for an expense: a keyword in its name first, then its category, then a plain
 * receipt. Pure and cheap, so lists can call it per row.
 */
export function iconFor(description: string, category?: ExpenseCategory | null): ExpenseIconInfo {
  const text = normalise(description);
  if (text) {
    const hay = ` ${text} `;
    const trimmed = ` ${text
      .split(" ")
      .map((w) => STRETCH.exec(w)?.[1] ?? w)
      .join(" ")} `;
    for (const { info, needles } of MATCHERS) {
      if (needles.some((n) => hay.includes(n) || trimmed.includes(n))) return info;
    }
  }
  return BY_CATEGORY[category ?? "other"];
}

/** The same kinds as emoji, for places that cannot draw an SVG icon (plain-text email, CSV). */
export const ICON_EMOJI: Record<string, string> = {
  "cooking-oil": "🫒",
  coffee: "☕",
  pizza: "🍕",
  dessert: "🍦",
  snacks: "🍪",
  drinks: "🥤",
  meal: "🍽️",
  eggs: "🥚",
  dairy: "🥛",
  bakery: "🥐",
  produce: "🥕",
  flight: "✈️",
  fuel: "⛽",
  ride: "🚗",
  utilities: "⚡",
  internet: "📶",
  cleaning: "🧽",
  furniture: "🪑",
  rent: "🏠",
  "grocery-store": "🛒",
  groceries: "🧺",
  online: "📦",
  medical: "💊",
  gift: "🎁",
  tickets: "🎟️",
  haircut: "✂️",
  stationery: "📚",
  electronics: "🎧",
  receipt: "🧾",
};

/** Short names for each kind, for filter chips and screen readers. */
export const ICON_LABELS: Record<string, string> = {
  "cooking-oil": "Cooking oil",
  coffee: "Coffee",
  pizza: "Pizza",
  dessert: "Dessert",
  snacks: "Snacks",
  drinks: "Drinks",
  meal: "Meals",
  eggs: "Eggs",
  dairy: "Dairy",
  bakery: "Bread",
  produce: "Fruit and veg",
  flight: "Flights",
  fuel: "Fuel",
  ride: "Rides",
  utilities: "Utilities",
  internet: "Internet",
  cleaning: "Cleaning",
  furniture: "Home things",
  rent: "Rent",
  "grocery-store": "Store runs",
  groceries: "Groceries",
  online: "Online orders",
  medical: "Medical",
  gift: "Gifts",
  tickets: "Tickets",
  haircut: "Haircuts",
  stationery: "Stationery",
  electronics: "Electronics",
  receipt: "Other",
};

const BY_KEY = new Map<string, ExpenseIconInfo>(
  [...MATCHERS.map((m) => m.info), ...Object.values(BY_CATEGORY)].map((i) => [i.key, i]),
);

/** The icon info for a key that `iconFor` returned; a plain receipt for anything else. */
export function iconByKey(key: string): ExpenseIconInfo {
  return BY_KEY.get(key) ?? BY_CATEGORY.other;
}

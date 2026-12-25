export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Dish = { isVeg: boolean; isEgg: boolean; jainFriendly: boolean; allergens: string[] };
export type Profile = { diet: Diet; allergens: string[] };
export const HIGH_VALUE_LIMIT = 2000;
export const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

const clean = (s: string) => s.trim().toLowerCase();

// Common words people use for the same allergen in the dataset.
const ALIASES: Record<string, string> = {
  nut: "tree_nut", nuts: "tree_nut", treenut: "tree_nut", "tree_nuts": "tree_nut",
  milk: "dairy", cheese: "dairy", butter: "dairy", paneer: "dairy",
  wheat: "gluten", egg: "egg",
  soya: "soy", soybean: "soy", soybeans: "soy",
  prawn: "shellfish", prawns: "shellfish", shrimp: "shellfish", crab: "shellfish",
  groundnut: "peanut", peanuts: "peanut",
};

// "No Peanuts" and "peanuts" both become "peanut".
export function normalizeAllergen(value: string): string {
  let key = clean(value).replace(/^no\s+/, "").replace(/[\s-]+/g, "_");
  if (key.endsWith("s")) key = key.slice(0, -1);
  return ALIASES[key] ?? key;
}

// Returns every reason a dish is unsafe. Empty array means allowed.
export function violations(p: Profile, d: Dish, extra: string[] = []): string[] {
  const banned = new Set([...p.allergens, ...extra].map(normalizeAllergen));
  const out = d.allergens.map(normalizeAllergen).filter((a) => banned.has(a)).map((a) => `allergen:${a}`);
  const egg = d.isEgg || d.allergens.map(normalizeAllergen).includes("egg");
  const ok =
    p.diet === "nonveg" ? true :
    p.diet === "eggetarian" ? d.isVeg || d.isEgg :
    p.diet === "veg" ? d.isVeg && !egg :
    p.diet === "jain" ? d.isVeg && d.jainFriendly && !egg :
    false; // unknown diet: refuse
  if (!ok) out.push(`diet:${p.diet}`);
  return out;
}

export const needsHighValueAck = (total: number) => total > HIGH_VALUE_LIMIT;

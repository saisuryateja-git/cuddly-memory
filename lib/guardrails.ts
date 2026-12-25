export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Dish = { isVeg: boolean; isEgg: boolean; jainFriendly: boolean; allergens: string[] };
export type Profile = { diet: Diet; allergens: string[] };
export const HIGH_VALUE_LIMIT = 2000;
const clean = (s: string) => s.trim().toLowerCase();

// Returns every reason a dish is unsafe. Empty array means allowed.
export function violations(p: Profile, d: Dish, extra: string[] = []): string[] {
  const banned = new Set([...p.allergens, ...extra].map(clean));
  const out = d.allergens.map(clean).filter((a) => banned.has(a)).map((a) => `allergen:${a}`);
  const egg = d.isEgg || d.allergens.map(clean).includes("egg");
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

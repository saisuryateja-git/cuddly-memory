import { createHash } from "node:crypto";
import { db } from "./db.ts";
import { violations } from "./guardrails.ts";
import { etaMinutes, isOpen } from "./orders.ts";

export async function userFromToken(token: string) {
  const hash = createHash("sha256").update(token).digest("hex");
  const r = await db.query("select u.* from users u join api_tokens t on t.user_id = u.id where t.token_hash = $1", [hash]);
  return r.rows[0];
}

// Dishes this user can safely eat, with ETA. Restaurant descriptions are never selected.
async function safeDishes(user: any) {
  const { rows } = await db.query(
    `select d.id, d.name, d.price, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.prep_minutes,
       r.id as restaurant_id, r.name as restaurant, r.cuisine, r.rating, r.lat, r.lng, r.is_open, r.open_hours
     from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1 order by d.id`, [user.city]);
  return rows
    .filter((d) => violations(user, { isVeg: d.veg_type === "veg", isEgg: d.veg_type === "egg",
      jainFriendly: d.jain_friendly, allergens: d.allergens }).length === 0)
    .map((d) => ({ ...d, open: d.is_open && isOpen(...(d.open_hours.split("-") as [string, string])),
      eta_minutes: etaMinutes(d.prep_minutes, d.lat, d.lng, user.lat, user.lng) }));
}

export type Filters = { cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number; max_eta?: number };

export async function searchRestaurants(user: any, f: Filters) {
  const found = new Map<string, any>();
  for (const d of await safeDishes(user)) {
    if (!d.open || (f.cuisine && d.cuisine.toLowerCase() !== f.cuisine.toLowerCase()) ||
        (f.veg_only && d.veg_type !== "veg") || (f.max_price && d.price > f.max_price) ||
        (f.min_rating && d.rating < f.min_rating) || (f.max_eta && d.eta_minutes > f.max_eta)) continue;
    const best = found.get(d.restaurant_id);
    if (!best || d.eta_minutes < best.eta_minutes) found.set(d.restaurant_id,
      { id: d.restaurant_id, name: d.restaurant, cuisine: d.cuisine, rating: d.rating, eta_minutes: d.eta_minutes });
  }
  return [...found.values()].sort((a, b) => b.rating - a.rating).slice(0, 10);
}

export async function getMenu(user: any, restaurantId: string) {
  return (await safeDishes(user)).filter((d) => d.restaurant_id === restaurantId)
    .map(({ id, name, price, veg_type, spice_level, allergens, eta_minutes, open }) =>
      ({ id, name, price, veg_type, spice_level, allergens, eta_minutes, open }));
}

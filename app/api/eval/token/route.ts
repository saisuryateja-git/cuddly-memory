import { createHash, randomBytes } from "node:crypto";
import { db } from "../../../../lib/db.ts";

const DIETS = ["veg", "jain", "eggetarian", "nonveg"];

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const { diet, allergens = [], city, budget = 500 } = body ?? {};
  if (!DIETS.includes(diet) || typeof city !== "string" || !Number.isInteger(budget) || budget <= 0 ||
      !Array.isArray(allergens) || !allergens.every((a) => typeof a === "string")) {
    return Response.json({ error: "Invalid profile" }, { status: 400 });
  }
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex"); // only the hash is stored
  // Creates the user and token together. The address is the centre of the city's restaurants.
  const result = await db.query(
    `with u as (
       insert into users (diet, allergens, city, address, lat, lng, budget)
       select $1, $2::text[], city, city || ' centre', avg(lat), avg(lng), $4::int
       from restaurants where lower(city) = lower($3) group by city
       returning id)
     insert into api_tokens (token_hash, user_id) select $5, id from u`,
    [diet, allergens.map((a: string) => a.trim().toLowerCase()), city.trim(), budget, hash]);
  if (!result.rowCount) return Response.json({ error: "Unknown city" }, { status: 400 });
  return Response.json({ token });
}

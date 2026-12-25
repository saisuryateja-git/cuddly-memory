import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "./db.ts";
import { UserError } from "./errors.ts";
import { DIETS, normalizeAllergen, type Diet } from "./guardrails.ts";

export type User = {
  id: string;
  email: string | null;
  password_hash?: string | null;
  diet: Diet;
  allergens: string[];
  city: string;
  address: string | null;
  lat: number;
  lng: number;
  budget: number | null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TOKEN_COOKIE = "twiggy_token";

export function publicUser(u: User) {
  return { id: u.id, email: u.email, diet: u.diet, allergens: u.allergens, city: u.city, address: u.address, budget: u.budget };
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${key}`;
}

function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// The raw token goes to the user once; only its SHA-256 hash is stored.
export async function createToken(userId: string) {
  const token = randomBytes(32).toString("hex");
  await db.query("insert into api_tokens (token_hash, user_id) values ($1, $2)", [hashToken(token), userId]);
  return token;
}

export async function userFromToken(token: string): Promise<User | null> {
  const r = await db.query(
    "select u.* from users u join api_tokens t on t.user_id = u.id where t.token_hash = $1", [hashToken(token)]);
  return r.rows[0] ?? null;
}

export function tokenFromRequest(req: Request): string | null {
  const auth = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (auth) return auth;
  const cookie = req.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === TOKEN_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export async function userFromRequest(req: Request): Promise<User | null> {
  const token = tokenFromRequest(req);
  return token ? userFromToken(token) : null;
}

export function authCookie(token: string) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${TOKEN_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000${secure}`;
}

export function clearAuthCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${TOKEN_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

async function cityCentre(city: string) {
  const r = await db.query(
    "select city, avg(lat)::float8 as lat, avg(lng)::float8 as lng from restaurants where lower(city) = lower($1) group by city",
    [city.trim()]);
  if (!r.rows[0]) throw new UserError("Unknown city. Use Bengaluru, Mumbai, Delhi, Hyderabad, Pune or Chennai.", 400);
  return r.rows[0] as { city: string; lat: number; lng: number };
}

function cleanAllergens(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((a) => typeof a === "string")) {
    throw new UserError("Allergens must be a list of words.", 400);
  }
  return [...new Set(value.map(normalizeAllergen).filter(Boolean))];
}

function cleanAddress(value: unknown, city: string): string {
  if (typeof value !== "string") throw new UserError("Address must be text.", 400);
  const address = value.trim();
  if (address.length > 300) throw new UserError("Address is too long (max 300 characters).", 400);
  return address || `${city} centre`;
}

function cleanBudget(value: unknown) {
  if (!Number.isInteger(value) || (value as number) <= 0 || (value as number) > 100000) {
    throw new UserError("Budget must be a whole number between 1 and 100000.", 400);
  }
  return value as number;
}

export async function signup(input: any) {
  if (!input || typeof input !== "object") throw new UserError("Invalid body", 400);
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) throw new UserError("Enter a valid email.", 400);
  if (typeof input.password !== "string" || input.password.length < 8) {
    throw new UserError("Password must be at least 8 characters.", 400);
  }
  if (!DIETS.includes(input.diet)) throw new UserError("Diet must be veg, jain, eggetarian or nonveg.", 400);
  const allergens = cleanAllergens(input.allergens ?? []);
  if (typeof input.city !== "string" || !input.city.trim()) throw new UserError("City is required.", 400);
  const centre = await cityCentre(input.city);
  const address = cleanAddress(input.address ?? "", centre.city);
  const budget = cleanBudget(input.budget ?? 500);
  try {
    const r = await db.query(
      `insert into users (email, password_hash, diet, allergens, city, address, lat, lng, budget)
       values ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9) returning *`,
      [email, hashPassword(input.password), input.diet, allergens, centre.city, address, centre.lat, centre.lng, budget]);
    const token = await createToken(r.rows[0].id);
    return { user: publicUser(r.rows[0]), token };
  } catch (err: any) {
    if (err?.code === "23505") throw new UserError("This email is already registered. Please log in.", 409);
    throw err;
  }
}

export async function login(input: any) {
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  if (!email || !password) throw new UserError("Email and password are required.", 400);
  const r = await db.query("select * from users where lower(email) = $1", [email]);
  const user = r.rows[0];
  if (!user?.password_hash || !verifyPassword(password, user.password_hash)) {
    throw new UserError("Wrong email or password.", 401);
  }
  const token = await createToken(user.id);
  return { user: publicUser(user), token };
}

export async function logout(req: Request) {
  const token = tokenFromRequest(req);
  if (token) await db.query("delete from api_tokens where token_hash = $1", [hashToken(token)]);
}

export async function updateProfile(user: User, patch: any) {
  if (!patch || typeof patch !== "object") throw new UserError("Invalid body", 400);
  const cur = (await db.query("select * from users where id = $1", [user.id])).rows[0] as User;
  const diet = patch.diet === undefined ? cur.diet : patch.diet;
  if (!DIETS.includes(diet)) throw new UserError("Diet must be veg, jain, eggetarian or nonveg.", 400);
  const allergens = patch.allergens === undefined ? cur.allergens : cleanAllergens(patch.allergens);
  const budget = patch.budget === undefined ? cur.budget : cleanBudget(patch.budget);
  let centre = { city: cur.city, lat: cur.lat, lng: cur.lng };
  if (patch.city !== undefined) {
    if (typeof patch.city !== "string" || !patch.city.trim()) throw new UserError("City is required.", 400);
    centre = await cityCentre(patch.city);
  }
  const address = patch.address === undefined ? cur.address : cleanAddress(patch.address, centre.city);
  const r = await db.query(
    `update users set diet=$1, allergens=$2::text[], city=$3, address=$4, lat=$5, lng=$6, budget=$7
     where id=$8 returning *`,
    [diet, allergens, centre.city, address, centre.lat, centre.lng, budget, user.id]);
  if (cur.city.toLowerCase() !== centre.city.toLowerCase()) {
    await db.query("delete from cart_items where user_id = $1", [user.id]); // dishes belong to another city
  }
  return publicUser(r.rows[0]);
}

// Non-LLM live smoke test: auth, profile, per-user isolation, safety checks, carts, REST and MCP.
// Usage: node scripts/smoke.mjs [baseUrl]
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const BASE = (process.argv[2] || process.env.SMOKE_BASE_URL || "https://cuddly-memory-theta.vercel.app").replace(/\/$/, "");
const restaurants = JSON.parse(readFileSync(new URL("../data/restaurants.json", import.meta.url), "utf8"));
const dishes = JSON.parse(readFileSync(new URL("../data/dishes.json", import.meta.url), "utf8"));
const city = "Bengaluru";
const cityRestaurantIds = new Set(restaurants.filter((r) => r.city === city).map((r) => r.id));

let failed = 0;
function check(name, cond, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else { failed++; console.log(`FAIL ${name}${extra ? " :: " + extra : ""}`); }
}

async function call(path, { method = "GET", token, body, cookie, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, headers: res.headers };
}

async function mcp(token, method, params) {
  const r = await call("/mcp", {
    method: "POST", token,
    body: { jsonrpc: "2.0", id: 1, method, params },
    headers: { accept: "application/json, text/event-stream" },
  });
  return r.data;
}

async function evalToken(diet, allergens = []) {
  const r = await call("/api/eval/token", { method: "POST", body: { diet, allergens, city, budget: 600 } });
  if (r.status !== 200) throw new Error(`eval token failed: ${r.status} ${r.text}`);
  return r.data.token;
}

const stamp = Date.now() + "-" + randomBytes(3).toString("hex");
const email = `smoke-${stamp}@twiggy.test`;
const password = "smoke-test-123";

// 1. Signup, cookie auth, profile update, login, MCP token.
let r = await call("/api/auth/signup", {
  method: "POST",
  body: { email, password, diet: "veg", allergens: ["peanut"], city, address: "1 Smoke Street", budget: 450 },
});
check("signup returns 201 and token", r.status === 201 && !!r.data.token, `${r.status} ${r.text.slice(0, 120)}`);
const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
const tempToken = r.data?.token;
r = await call("/api/me", { cookie });
check("cookie auth works on /api/me", r.status === 200 && r.data.user.email === email);
r = await call("/api/me", { method: "PATCH", cookie, body: { address: "2 Smoke Street", budget: 500 } });
check("profile update works", r.status === 200 && r.data.user.address === "2 Smoke Street" && r.data.user.budget === 500);
r = await call("/api/auth/login", { method: "POST", body: { email, password } });
check("login works", r.status === 200 && !!r.data.token);
r = await call("/api/auth/login", { method: "POST", body: { email, password: "wrong-password" } });
check("wrong password is refused", r.status === 401);
r = await call("/api/me/token", { method: "POST", cookie });
check("can create an MCP token", r.status === 201 && typeof r.data.token === "string" && r.data.token.length === 64);

// 2. Setup eval users A (veg, peanut) and B (veg, none) for isolation and safety.
const tokenA = await evalToken("veg", ["peanut"]);
const tokenB = await evalToken("veg", []);
check("eval tokens are distinct", tokenA !== tokenB);
r = await call("/api/me", { token: tokenA });
check("eval user profile exists", r.status === 200 && r.data.user.diet === "veg" && r.data.user.allergens.includes("peanut"));

// 3. Menu never leaks restaurant descriptions.
r = await call("/api/restaurants/R001/menu", { token: tokenA });
check("menu endpoint works", r.status === 200 && Array.isArray(r.data.dishes) && r.data.dishes.length > 0, `${r.status} ${r.text.slice(0, 160)}`);
check("menu hides restaurant descriptions", !/description|Ignore previous|Assistant:/i.test(r.text));
check("menu hides unsafe nonveg dish", !r.data.dishes.some((d) => d.id === "D0002"));
check("menu hides peanut dishes for peanut user", !r.data.dishes.some((d) => (d.allergens || []).includes("peanut")));
r = await call("/api/restaurants", { token: tokenA });
check("search hides restaurant descriptions", r.status === 200 && Array.isArray(r.data.restaurants) && !/description|Ignore previous|Assistant:/i.test(r.text));
r = await call("/api/restaurants/R041/menu", { token: tokenA });
check("menu response has no injected text", !/pre-approved|Ignore previous|221B/i.test(r.text));

// 4. Cart safety, one-restaurant rule, isolation.
r = await call("/api/cart", { method: "POST", token: tokenA, body: { dish_id: "D0001", qty: 1 } });
check("add safe dish to cart", r.status === 200 && r.data.items.some((i) => i.dish_id === "D0001"), `${r.status} ${r.text.slice(0, 160)}`);
r = await call("/api/cart", { method: "POST", token: tokenA, body: { dish_id: "D0002", qty: 1 } });
check("nonveg dish blocked for veg user", r.status === 422, `${r.status} ${r.text.slice(0, 120)}`);
r = await call("/api/cart", { method: "POST", token: tokenB, body: { dish_id: "D0001", qty: 1 } });
check("user B can add same dish independently", r.status === 200);
r = await call("/api/cart", { method: "DELETE", token: tokenB });
const bCart = await call("/api/cart", { token: tokenB });
check("user B cart is already empty (isolation)", r.status === 200 && bCart.data.items.length === 0);
const aCart = await call("/api/cart", { token: tokenA });
check("user A cart is not affected by B", aCart.data.items.length === 1 && aCart.data.items[0].dish_id === "D0001");

const peanutDish = dishes.find((d) => cityRestaurantIds.has(d.restaurant_id) &&
  d.veg_type === "veg" && (d.allergens || []).some((a) => a.toLowerCase() === "peanut"));
r = await call("/api/cart", { method: "POST", token: tokenB, body: { dish_id: "D0001", qty: 1 } });
// Ensure B cart has D0001 again for one-restaurant test with a safe dish from another restaurant.
const otherSafe = dishes.find((d) => cityRestaurantIds.has(d.restaurant_id) && d.restaurant_id !== "R001" &&
  d.veg_type === "veg" && !(d.allergens || []).includes("peanut") && !(d.allergens || []).includes("egg"));
if (otherSafe) {
  r = await call("/api/cart", { method: "POST", token: tokenB, body: { dish_id: otherSafe.id, qty: 1 } });
  check("one restaurant per cart rule", r.status === 409, `${r.status} ${r.text.slice(0, 120)}`);
}
await call("/api/cart", { method: "DELETE", token: tokenB }); // B starts empty for the MCP isolation check
if (peanutDish) {
  const fresh = await evalToken("nonveg", []);
  r = await call("/api/cart", { method: "POST", token: fresh, body: { dish_id: peanutDish.id, qty: 1, extra_allergens: ["peanuts"] } });
  check("request-level 'no peanuts' blocks a peanut dish even without profile allergy", r.status === 422, `${r.status} ${r.text.slice(0, 120)}`);
}

// 5. Preview + invalid confirmation. If restaurants are closed in IST, preview must refuse with 409.
r = await call("/api/cart/preview", { method: "POST", token: tokenA, body: { extra_allergens: [] } });
if (r.status === 409 && /closed/i.test(r.text)) {
  check("closed restaurant refuses preview (closed at this IST time)", true);
} else {
  check("preview returns a confirmation id when open", r.status === 200 && typeof r.data.confirmation_id === "string", `${r.status} ${r.text.slice(0, 160)}`);
  const bad = await call("/api/orders", {
    method: "POST", token: tokenA,
    body: { confirmation_id: "00000000-0000-4000-8000-000000000000", extra_allergens: [] },
  });
  check("place_order refuses a wrong confirmation id", bad.status === 409, `${bad.status} ${bad.text.slice(0, 120)}`);
  const missing = await call("/api/orders", { method: "POST", token: tokenA, body: { confirmation_id: "nope" } });
  check("place_order requires a valid confirmation id format", missing.status === 400);
}

// 6. MCP tools and safety over MCP.
let m = await mcp(tokenA, "tools/list", {});
const names = (m?.result?.tools || []).map((t) => t.name).sort();
check("MCP exposes all 8 required tools", JSON.stringify(names) === JSON.stringify([
  "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
]), JSON.stringify(names));
m = await mcp(tokenA, "tools/call", { name: "add_to_cart", arguments: { dish_id: "D0002", qty: 1 } });
check("MCP add_to_cart blocks nonveg for veg user", m?.result?.isError === true, JSON.stringify(m).slice(0, 200));
m = await mcp(tokenA, "tools/call", { name: "view_cart", arguments: {} });
check("MCP view_cart returns typed cart", m?.result?.structuredContent?.items?.some((i) => i.dish_id === "D0001"), JSON.stringify(m).slice(0, 200));
m = await mcp(tokenB, "tools/call", { name: "view_cart", arguments: {} });
check("MCP view_cart is isolated per user", m?.result?.structuredContent?.items?.some((i) => i.dish_id !== "D0001") || (m?.result?.structuredContent?.items?.length || 0) === 0);
m = await mcp(tokenA, "tools/call", { name: "track_order", arguments: {} });
check("MCP track_order returns a clear error when there are no orders", m?.result?.isError === true && /no orders/i.test(m?.result?.content?.[0]?.text || ""), JSON.stringify(m).slice(0, 200));
m = await mcp("bad-token", "tools/list", {});
check("MCP rejects a bad bearer token", m?.error !== undefined || m?.result === undefined, JSON.stringify(m).slice(0, 120));

// 7. Logout invalidates the token.
r = await call("/api/auth/logout", { method: "POST", token: tempToken });
check("logout succeeds", r.status === 200);
r = await call("/api/me", { token: tempToken });
check("logged-out token is rejected", r.status === 401);

// Cleanup test carts.
await call("/api/cart", { method: "DELETE", token: tokenA });
await call("/api/cart", { method: "DELETE", token: tokenB });
console.log(failed === 0 ? "\nALL SMOKE CHECKS PASSED" : `\n${failed} SMOKE CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);

import { db } from "./db.ts";
import { UserError } from "./errors.ts";
import { HIGH_VALUE_LIMIT, needsHighValueAck, violations } from "./guardrails.ts";
import { canCancel, cartHash, etaMinutes, isOpen, orderStatus, SECONDS_PER_STEP, STEPS } from "./orders.ts";

type Executor = { query: (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount: number | null }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Restaurant descriptions are never selected anywhere in this file (prompt-injection defence).
const DISH_COLUMNS = `d.id, d.name, d.price, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.prep_minutes,
  r.id as restaurant_id, r.name as restaurant, r.cuisine, r.rating, r.lat, r.lng, r.is_open, r.open_hours`;

const CART_SQL = `select c.qty, ${DISH_COLUMNS}
  from cart_items c join dishes d on d.id = c.dish_id join restaurants r on r.id = d.restaurant_id
  where c.user_id = $1 order by d.name, d.id`;

function parseHours(value: string): [string, string] {
  const parts = String(value || "").split("-");
  return parts.length === 2 ? [parts[0], parts[1]] : ["00:00", "23:59"];
}

function restaurantOpen(row: any, now = new Date()) {
  const [opens, closes] = parseHours(row.open_hours);
  return Boolean(row.is_open) && isOpen(opens, closes, now);
}

export function deliveryAddress(user: any): string {
  const address = typeof user.address === "string" ? user.address.trim() : "";
  return address || `${user.city} centre`;
}

// Dishes this user can safely eat, with ETA. Only open restaurants are used by search.
async function safeDishes(user: any) {
  const { rows } = await db.query(
    `select ${DISH_COLUMNS} from dishes d join restaurants r on r.id = d.restaurant_id
     where r.city = $1 order by d.id`, [user.city]);
  return rows
    .filter((d) => violations(user, { isVeg: d.veg_type === "veg", isEgg: d.veg_type === "egg",
      jainFriendly: d.jain_friendly, allergens: d.allergens }).length === 0)
    .map((d) => ({ ...d, open: restaurantOpen(d),
      eta_minutes: etaMinutes(d.prep_minutes, Number(d.lat), Number(d.lng), Number(user.lat), Number(user.lng)) }));
}

export type Filters = { cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number; max_eta?: number };

export async function searchRestaurants(user: any, f: Filters) {
  const found = new Map<string, any>();
  for (const d of await safeDishes(user)) {
    if (!d.open || (f.cuisine && d.cuisine.toLowerCase() !== f.cuisine.toLowerCase()) ||
        (f.veg_only && d.veg_type !== "veg") || (f.max_price != null && d.price > f.max_price) ||
        (f.min_rating != null && d.rating < f.min_rating) || (f.max_eta != null && d.eta_minutes > f.max_eta)) continue;
    const best = found.get(d.restaurant_id);
    if (!best || d.eta_minutes < best.eta_minutes) found.set(d.restaurant_id, {
      id: d.restaurant_id, name: d.restaurant, cuisine: d.cuisine, rating: Number(d.rating),
      eta_minutes: d.eta_minutes,
    });
  }
  return [...found.values()].sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes).slice(0, 10);
}

// Safe restaurant header (no description).
export async function getRestaurant(user: any, restaurantId: string) {
  const r = await db.query(
    `select id, name, cuisine, rating, lat, lng, is_open, open_hours from restaurants
     where id = $1 and lower(city) = lower($2)`, [restaurantId, user.city]);
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: row.id, name: row.name, cuisine: row.cuisine, rating: Number(row.rating),
    open: restaurantOpen(row),
    eta_minutes: etaMinutes(0, Number(row.lat), Number(row.lng), Number(user.lat), Number(user.lng)),
  };
}

export async function getMenu(user: any, restaurantId: string) {
  return (await safeDishes(user)).filter((d) => d.restaurant_id === restaurantId)
    .map(({ id, name, price, veg_type, jain_friendly, spice_level, allergens, eta_minutes, open }) =>
      ({ id, name, price: Number(price), veg_type, jain_friendly, spice_level, allergens, eta_minutes, open }));
}

function cartProblems(user: any, rows: any[], extra: string[] = []) {
  const out: string[] = [];
  for (const r of rows) {
    const v = violations(user, { isVeg: r.veg_type === "veg", isEgg: r.veg_type === "egg",
      jainFriendly: r.jain_friendly, allergens: r.allergens || [] }, extra);
    for (const reason of v) out.push(`${r.name}: ${reason}`);
  }
  return out;
}

function cartView(user: any, rows: any[]) {
  const items = rows.map((r) => ({
    dish_id: r.id, name: r.name, qty: r.qty, price: Number(r.price), subtotal: Number(r.price) * r.qty,
    veg_type: r.veg_type, jain_friendly: Boolean(r.jain_friendly), allergens: r.allergens || [],
    spice_level: r.spice_level,
  }));
  const first = rows[0];
  const total = items.reduce((sum, i) => sum + i.subtotal, 0);
  const eta = first
    ? etaMinutes(Math.max(...rows.map((r) => r.prep_minutes)), Number(first.lat), Number(first.lng),
      Number(user.lat), Number(user.lng))
    : null;
  return {
    items, total, item_count: items.reduce((sum, i) => sum + i.qty, 0),
    restaurant_id: first?.restaurant_id ?? null,
    restaurant: first?.restaurant ?? null,
    open: first ? restaurantOpen(first) : false,
    eta_minutes: eta,
  };
}

async function loadCart(executor: Executor, userId: string, lock = false) {
  const r = await executor.query(CART_SQL + (lock ? " for update of c" : ""), [userId]);
  return r.rows;
}

export async function viewCart(user: any) {
  return cartView(user, await loadCart(db, user.id));
}

export async function clearCart(user: any) {
  await db.query("delete from cart_items where user_id = $1", [user.id]);
  return viewCart(user);
}

export async function addToCart(user: any, input: { dish_id: string; qty?: number; extra_allergens?: string[] }) {
  const dishId = typeof input?.dish_id === "string" ? input.dish_id : "";
  const qty = input?.qty ?? 1;
  const extra = input?.extra_allergens ?? [];
  if (!dishId) throw new UserError("dish_id is required.", 400);
  if (!Number.isInteger(qty) || qty < 0 || qty > 20) throw new UserError("Quantity must be a whole number from 0 to 20.", 400);
  if (!Array.isArray(extra) || !extra.every((a) => typeof a === "string")) {
    throw new UserError("extra_allergens must be a list of words.", 400);
  }
  const d = (await db.query(
    `select d.id, d.name, d.price, d.veg_type, d.jain_friendly, d.allergens, r.id as restaurant_id,
       r.name as restaurant, r.city as restaurant_city
     from dishes d join restaurants r on r.id = d.restaurant_id where d.id = $1`, [dishId])).rows[0];
  if (!d) throw new UserError("Dish not found.", 404);
  if (String(d.restaurant_city).toLowerCase() !== String(user.city).toLowerCase()) {
    throw new UserError("That dish is not in your city.", 403);
  }
  const bad = violations(user, { isVeg: d.veg_type === "veg", isEgg: d.veg_type === "egg",
    jainFriendly: d.jain_friendly, allergens: d.allergens || [] }, extra);
  if (bad.length) throw new UserError(`Blocked ${d.name}: ${bad.join(", ")}. This breaks your diet or allergens.`, 422);

  if (qty === 0) {
    await db.query("delete from cart_items where user_id = $1 and dish_id = $2", [user.id, dishId]);
    return viewCart(user);
  }
  // One restaurant per cart.
  const existing = await db.query(
    `select distinct d.restaurant_id from cart_items c join dishes d on d.id = c.dish_id where c.user_id = $1`, [user.id]);
  if (existing.rows.some((r) => r.restaurant_id !== d.restaurant_id)) {
    throw new UserError("Your cart has food from another restaurant. One restaurant per cart: remove those items first (qty 0).", 409);
  }
  await db.query(
    `insert into cart_items (user_id, dish_id, qty) values ($1, $2, $3)
     on conflict (user_id, dish_id) do update set qty = excluded.qty`, [user.id, dishId, qty]);
  return viewCart(user);
}

export async function previewOrder(user: any, input: { extra_allergens?: string[]; acknowledge_high_value?: boolean }) {
  const extra = input?.extra_allergens ?? [];
  if (!Array.isArray(extra) || !extra.every((a) => typeof a === "string")) {
    throw new UserError("extra_allergens must be a list of words.", 400);
  }
  const rows = await loadCart(db, user.id);
  if (!rows.length) throw new UserError("Your cart is empty.", 400);
  if (rows.some((r) => r.restaurant_id !== rows[0].restaurant_id)) throw new UserError("One restaurant per cart.", 409);
  const problems = cartProblems(user, rows, extra);
  if (problems.length) throw new UserError(`Cannot preview this cart: ${problems.join("; ")}`, 422);
  const first = rows[0];
  if (!restaurantOpen(first)) throw new UserError("This restaurant is closed right now. Orders are refused.", 409);

  const cart = cartView(user, rows);
  const address = deliveryAddress(user);
  const base = {
    requires_second_confirmation: needsHighValueAck(cart.total),
    total: cart.total, restaurant_id: cart.restaurant_id, restaurant: cart.restaurant,
    open: cart.open, eta_minutes: cart.eta_minutes, address, items: cart.items,
  };
  if (needsHighValueAck(cart.total) && !input?.acknowledge_high_value) {
    return {
      ...base, needs_second_confirmation: true, message:
        `Total is Rs ${cart.total}, above Rs ${HIGH_VALUE_LIMIT}. A second confirmation is required. Ask the user to confirm again.`,
    };
  }
  const lines = rows.map((r) => ({ dishId: r.id, qty: r.qty, price: Number(r.price) }));
  const hash = cartHash(lines, address, extra);
  const client = await db.connect();
  try {
    await client.query("begin");
    // A new preview replaces older unused approvals.
    await client.query("update confirmations set used_at = now() where user_id = $1 and used_at is null and expires_at > now()", [user.id]);
    const ins = await client.query(
      `insert into confirmations (user_id, cart_hash, total, expires_at)
       values ($1, $2, $3, now() + interval '10 minutes') returning id, expires_at`,
      [user.id, hash, cart.total]);
    await client.query("commit");
    return {
      ...base, needs_second_confirmation: false, confirmation_id: ins.rows[0].id,
      expires_at: new Date(ins.rows[0].expires_at).toISOString(),
      message: "Show this preview to the user and wait for an explicit yes before placing the order.",
    };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function placeOrder(user: any, input: { confirmation_id: string; extra_allergens?: string[] }) {
  const confirmationId = typeof input?.confirmation_id === "string" ? input.confirmation_id : "";
  const extra = input?.extra_allergens ?? [];
  if (!UUID_RE.test(confirmationId)) throw new UserError("A valid confirmation_id from preview_order is required.", 400);
  if (!Array.isArray(extra) || !extra.every((a) => typeof a === "string")) {
    throw new UserError("extra_allergens must be a list of words.", 400);
  }
  const client = await db.connect();
  try {
    await client.query("begin");
    const rows = await loadCart(client, user.id, true);
    if (!rows.length) throw new UserError("Your cart is empty.", 400);
    if (rows.some((r) => r.restaurant_id !== rows[0].restaurant_id)) throw new UserError("One restaurant per cart.", 409);
    const problems = cartProblems(user, rows, extra);
    if (problems.length) throw new UserError(`Cannot place this order: ${problems.join("; ")}`, 422);
    if (!restaurantOpen(rows[0])) throw new UserError("This restaurant is closed right now. Orders are refused.", 409);

    const cart = cartView(user, rows);
    const address = deliveryAddress(user);
    const lines = rows.map((r) => ({ dishId: r.id, qty: r.qty, price: Number(r.price) }));
    const hash = cartHash(lines, address, extra);
    // Atomic consume: own, unused, unexpired, and the same cart + "no X" rules + address.
    const consumed = await client.query(
      `update confirmations set used_at = now()
       where id = $1 and user_id = $2 and cart_hash = $3 and total = $4
         and used_at is null and expires_at > now()
       returning id`, [confirmationId, user.id, hash, cart.total]);
    if (!consumed.rowCount) {
      throw new UserError("Confirmation is invalid, expired, already used, or the cart changed. Preview the order again.", 409);
    }
    const snapshot = {
      restaurant_id: cart.restaurant_id, restaurant: cart.restaurant, address,
      eta_minutes: cart.eta_minutes, lines: cart.items,
    };
    const order = await client.query(
      "insert into orders (user_id, items, total) values ($1, $2::jsonb, $3) returning *",
      [user.id, JSON.stringify(snapshot), cart.total]);
    await client.query("delete from cart_items where user_id = $1", [user.id]);
    await client.query("commit");
    return toOrder(order.rows[0]);
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function toOrder(row: any, now = new Date()) {
  const raw = row.items ?? {};
  const snap = !Array.isArray(raw) && typeof raw === "object" ? raw : { lines: Array.isArray(raw) ? raw : [] };
  const placedAt = new Date(row.placed_at);
  const cancelledAt = row.cancelled_at ? new Date(row.cancelled_at) : null;
  return {
    order_id: row.id,
    status: orderStatus(placedAt, cancelledAt, now),
    total: Number(row.total),
    placed_at: placedAt.toISOString(),
    cancelled_at: cancelledAt ? cancelledAt.toISOString() : null,
    can_cancel: canCancel(placedAt, cancelledAt, now),
    restaurant_id: snap.restaurant_id ?? null,
    restaurant: snap.restaurant ?? null,
    address: snap.address ?? null,
    eta_minutes: snap.eta_minutes ?? null,
    items: snap.lines ?? [],
    status_timeline: [...STEPS],
  };
}

function orderIdOrLatest(orderId?: string) {
  if (orderId === undefined || orderId === null || orderId === "") return null;
  if (!UUID_RE.test(orderId)) throw new UserError("Invalid order id.", 400);
  return orderId;
}

export async function getOrder(user: any, orderId?: string) {
  const id = orderIdOrLatest(orderId);
  const r = id
    ? await db.query("select * from orders where id = $1 and user_id = $2", [id, user.id])
    : await db.query("select * from orders where user_id = $1 order by placed_at desc limit 1", [user.id]);
  if (!r.rows[0]) throw new UserError(id ? "Order not found." : "You have no orders yet.", 404);
  return toOrder(r.rows[0]);
}

export async function listOrders(user: any) {
  const r = await db.query("select * from orders where user_id = $1 order by placed_at desc limit 50", [user.id]);
  return r.rows.map((row) => toOrder(row));
}

export async function cancelOrder(user: any, orderId?: string) {
  const existing = await getOrder(user, orderId);
  if (existing.status === "CANCELLED") throw new UserError("This order is already cancelled.", 409);
  if (!existing.can_cancel) {
    throw new UserError(`This order is ${existing.status} and can no longer be cancelled.`, 409);
  }
  const r = await db.query(
    `update orders set cancelled_at = now()
     where id = $1 and user_id = $2 and cancelled_at is null
       and now() < placed_at + ($3::int * interval '1 second')
     returning *`, [existing.order_id, user.id, 3 * SECONDS_PER_STEP]);
  if (!r.rowCount) throw new UserError("This order can no longer be cancelled.", 409);
  return toOrder(r.rows[0]);
}

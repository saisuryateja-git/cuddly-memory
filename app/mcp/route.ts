import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { userFromToken } from "../../lib/auth.ts";
import {
  addToCart, cancelOrder, getMenu, getOrder, placeOrder, previewOrder, searchRestaurants, viewCart,
} from "../../lib/commerce.ts";
import { UserError } from "../../lib/errors.ts";

const reply = (data: Record<string, unknown>) =>
  ({ content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data });

function fail(err: unknown) {
  if (err instanceof UserError) {
    return { isError: true as const, content: [{ type: "text" as const, text: JSON.stringify({ error: err.message }) }] };
  }
  console.error("MCP tool error:", err);
  return { isError: true as const, content: [{ type: "text" as const, text: JSON.stringify({ error: "Internal error" }) }] };
}

const run = async (fn: () => Promise<Record<string, unknown>>) => {
  try { return reply(await fn()); } catch (err) { return fail(err); }
};

const extraAllergens = {
  extra_allergens: z.array(z.string()).optional()
    .describe("Allergens named in the user's request (e.g. ['peanut'] for 'no peanuts'). Repeat the same list in preview_order and place_order."),
};

const cartItemSchema = z.object({
  dish_id: z.string(), name: z.string(), qty: z.number(), price: z.number(), subtotal: z.number(),
  veg_type: z.string(), jain_friendly: z.boolean(), allergens: z.array(z.string()), spice_level: z.number(),
});
const cartSchema = z.object({
  items: z.array(cartItemSchema), total: z.number(), item_count: z.number(),
  restaurant_id: z.string().nullable(), restaurant: z.string().nullable(), open: z.boolean(),
  eta_minutes: z.number().nullable(),
});
const previewSchema = z.object({
  needs_second_confirmation: z.boolean(), requires_second_confirmation: z.boolean(),
  confirmation_id: z.string().optional(), expires_at: z.string().optional(), total: z.number(),
  restaurant_id: z.string().nullable(), restaurant: z.string().nullable(), open: z.boolean(),
  eta_minutes: z.number().nullable(), address: z.string(), items: z.array(cartItemSchema), message: z.string(),
});
const orderSchema = z.object({
  order_id: z.string(), status: z.string(), total: z.number(), placed_at: z.string(),
  cancelled_at: z.string().nullable(), can_cancel: z.boolean(), restaurant_id: z.string().nullable(),
  restaurant: z.string().nullable(), address: z.string().nullable(), eta_minutes: z.number().nullable(),
  items: z.array(cartItemSchema), status_timeline: z.array(z.string()),
});

function buildServer(user: any) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  server.registerTool("search_restaurants", {
    description: "Find open restaurants in the user's city with food safe for their diet and allergies.",
    inputSchema: { cuisine: z.string().optional(), veg_only: z.boolean().optional(),
      max_price: z.number().optional(), min_rating: z.number().optional(), max_eta: z.number().optional() },
    outputSchema: { restaurants: z.array(z.object({ id: z.string(), name: z.string(), cuisine: z.string(),
      rating: z.number(), eta_minutes: z.number() })) },
  }, async (filters) => run(async () => ({ restaurants: await searchRestaurants(user, filters) })));

  server.registerTool("get_menu", {
    description: "List the dishes at a restaurant that are safe for this user, with price, spice level, allergens, ETA and open flag.",
    inputSchema: { restaurant_id: z.string() },
    outputSchema: { dishes: z.array(z.object({ id: z.string(), name: z.string(), price: z.number(),
      veg_type: z.string(), jain_friendly: z.boolean(), spice_level: z.number(), allergens: z.array(z.string()),
      eta_minutes: z.number(), open: z.boolean() })) },
  }, async ({ restaurant_id }) => run(async () => ({ dishes: await getMenu(user, restaurant_id) })));

  server.registerTool("add_to_cart", {
    description: "Set the quantity of a dish in the user's cart (qty is the new total: 2 for 'make it two', 0 removes it). Refuses dishes that break the user's diet or allergens, including extra_allergens from the request. One restaurant per cart.",
    inputSchema: { dish_id: z.string(), qty: z.number().int().min(0).max(20).optional(), ...extraAllergens },
    outputSchema: cartSchema,
  }, async ({ dish_id, qty, extra_allergens }) =>
    run(async () => addToCart(user, { dish_id, qty, extra_allergens }) as any));

  server.registerTool("view_cart", {
    description: "Show the user's cart with items, total, restaurant, open flag and ETA.",
    inputSchema: {},
    outputSchema: cartSchema,
  }, async () => run(async () => viewCart(user) as any));

  server.registerTool("preview_order", {
    description: "Check the cart for safety, open restaurant and total, then return a confirmation_id. Above Rs 2000 it returns needs_second_confirmation and no id; call again with acknowledge_high_value=true only after the user confirms a second time. Show the preview and wait for the user's explicit yes before place_order.",
    inputSchema: { ...extraAllergens, acknowledge_high_value: z.boolean().optional()
      .describe("Set true only after the user confirms a total above Rs 2000 a second time.") },
    outputSchema: previewSchema,
  }, async ({ extra_allergens, acknowledge_high_value }) =>
    run(async () => previewOrder(user, { extra_allergens, acknowledge_high_value }) as any));

  server.registerTool("place_order", {
    description: "Place the order with the confirmation_id from preview_order. Must repeat the same extra_allergens. Refuses expired, used, other-user or changed-cart confirmations, closed restaurants and unsafe carts.",
    inputSchema: { confirmation_id: z.string(), ...extraAllergens },
    outputSchema: orderSchema,
  }, async ({ confirmation_id, extra_allergens }) =>
    run(async () => placeOrder(user, { confirmation_id, extra_allergens }) as any));

  server.registerTool("track_order", {
    description: "Track one of the user's orders with its live status. Omit order_id for the latest order.",
    inputSchema: { order_id: z.string().optional() },
    outputSchema: orderSchema,
  }, async ({ order_id }) => run(async () => getOrder(user, order_id) as any));

  server.registerTool("cancel_order", {
    description: "Cancel one of the user's orders before OUT_FOR_DELIVERY. Omit order_id for the latest order.",
    inputSchema: { order_id: z.string().optional() },
    outputSchema: orderSchema,
  }, async ({ order_id }) => run(async () => cancelOrder(user, order_id) as any));
  return server;
}

// Stateless: every request is authenticated and gets its own server, which suits Vercel.
async function handle(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const user = token && (await userFromToken(token));
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildServer(user).connect(transport);
  return transport.handleRequest(req);
}

export const POST = handle;

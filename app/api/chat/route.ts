import { isStepCount, streamText, tool, type ModelMessage } from "ai";
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { z } from "zod";
import { userFromRequest } from "../../../lib/auth.ts";
import { buildInstructions, historyHasHighValuePreview, isAffirmative } from "../../../lib/chat-rules.ts";
import {
  addToCart, cancelOrder, deliveryAddress, getMenu, getOrder, getRestaurant, placeOrder, previewOrder,
  searchRestaurants, viewCart,
} from "../../../lib/commerce.ts";
import { UserError } from "../../../lib/errors.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../lib/http.ts";

export const maxDuration = 60;

const CART_TOOLS = new Set(["add_to_cart", "view_cart", "preview_order", "place_order"]);

// Direct Gemini/Groq when a key exists; otherwise Vercel AI Gateway (works on Vercel with OIDC).
function getModel() {
  const override = process.env.CHAT_MODEL?.trim();
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) return google(override || "gemini-3.5-flash-lite");
  if (process.env.GROQ_API_KEY) return groq(override || "openai/gpt-oss-120b");
  return override || "google/gemini-3.5-flash-lite";
}

function cleanHistory(raw: unknown): ModelMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ModelMessage[] = [];
  for (const m of raw.slice(-40)) {
    if (!m || typeof m !== "object") continue;
    const role = (m as any).role;
    if (role !== "user" && role !== "assistant" && role !== "tool") continue; // never accept a system message
    try {
      if (JSON.stringify(m).length > 30000) continue;
    } catch {
      continue;
    }
    out.push(m as ModelMessage);
  }
  return out;
}

function toolError(err: unknown) {
  if (err instanceof UserError) return { error: err.message };
  console.error("Chat tool failed:", err);
  return { error: "Something went wrong. Please try again." };
}

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const body = await readJson(req);
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 2000) return json({ error: "Message must be 1 to 2000 characters." }, 400);
    const history = cleanHistory(body?.history);

    const cart = await viewCart(user);
    const state = { previewedThisTurn: false };

    const tools = {
      search_restaurants: tool({
        description: "Find open restaurants in the user's city with food safe for their diet and allergies.",
        inputSchema: z.object({
          cuisine: z.string().optional(), veg_only: z.boolean().optional(), max_price: z.number().optional(),
          min_rating: z.number().optional(), max_eta: z.number().optional(),
        }),
        execute: async (filters) => {
          try { return { restaurants: await searchRestaurants(user, filters) }; } catch (e) { return toolError(e); }
        },
      }),
      get_menu: tool({
        description: "List dishes at a restaurant that are safe for this user, with id, price, allergens, ETA and open flag.",
        inputSchema: z.object({ restaurant_id: z.string() }),
        execute: async ({ restaurant_id }) => {
          try {
            const restaurant = await getRestaurant(user, restaurant_id);
            if (!restaurant) return { error: "Restaurant not found in your city." };
            return { restaurant, dishes: await getMenu(user, restaurant_id) };
          } catch (e) { return toolError(e); }
        },
      }),
      add_to_cart: tool({
        description: "Set the quantity of a dish in the cart (qty is the new total, 0 removes). Pass extra_allergens named in the request.",
        inputSchema: z.object({
          dish_id: z.string(),
          qty: z.number().int().min(0).max(20).optional(),
          extra_allergens: z.array(z.string()).optional(),
        }),
        execute: async ({ dish_id, qty, extra_allergens }) => {
          try { return await addToCart(user, { dish_id, qty: qty ?? 1, extra_allergens }); } catch (e) { return toolError(e); }
        },
      }),
      view_cart: tool({
        description: "Show the current cart with items, total, restaurant, open flag and ETA.",
        inputSchema: z.object({}),
        execute: async () => {
          try { return await viewCart(user); } catch (e) { return toolError(e); }
        },
      }),
      preview_order: tool({
        description: "Check the cart for safety, open restaurant and total, then return a confirmation_id. Above Rs 2000 returns needs_second_confirmation first.",
        inputSchema: z.object({
          extra_allergens: z.array(z.string()).optional(),
          acknowledge_high_value: z.boolean().optional(),
        }),
        execute: async ({ extra_allergens, acknowledge_high_value }) => {
          try {
            // Chat ignores the model's ack flag. It is allowed only after a prior high-value preview AND a clear yes.
            const ack = isAffirmative(message) && historyHasHighValuePreview(history);
            const result = await previewOrder(user, { extra_allergens, acknowledge_high_value: ack });
            if ("confirmation_id" in result && result.confirmation_id) state.previewedThisTurn = true;
            return result;
          } catch (e) { return toolError(e); }
        },
      }),
      place_order: tool({
        description: "Place the order with the confirmation_id from the shown preview. Only allowed after the user replies yes.",
        inputSchema: z.object({
          confirmation_id: z.string(),
          extra_allergens: z.array(z.string()).optional(),
        }),
        execute: async ({ confirmation_id, extra_allergens }) => {
          if (state.previewedThisTurn) {
            return { error: "You just created a preview. Show it and ask the user to reply yes before calling place_order." };
          }
          if (!isAffirmative(message)) {
            return { error: "Do not place the order yet. Ask the user to reply yes to the shown preview." };
          }
          try { return await placeOrder(user, { confirmation_id, extra_allergens }); } catch (e) { return toolError(e); }
        },
      }),
      track_order: tool({
        description: "Track one of the user's orders. Omit order_id for the latest order.",
        inputSchema: z.object({ order_id: z.string().optional() }),
        execute: async ({ order_id }) => {
          try { return await getOrder(user, order_id); } catch (e) { return toolError(e); }
        },
      }),
      cancel_order: tool({
        description: "Cancel one of the user's orders before OUT_FOR_DELIVERY. Omit order_id for the latest order.",
        inputSchema: z.object({ order_id: z.string().optional() }),
        execute: async ({ order_id }) => {
          try { return await cancelOrder(user, order_id); } catch (e) { return toolError(e); }
        },
      }),
    };

    const result = streamText({
      model: getModel(),
      instructions: buildInstructions(user, cart, deliveryAddress(user)),
      messages: [...history, { role: "user", content: message }],
      tools,
      stopWhen: isStepCount(12),
      onError(err) { console.error("LLM error:", err); },
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: unknown) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        try {
          for await (const part of result.stream) {
            if (part.type === "text-delta") {
              send({ type: "text", text: part.text });
            } else if (part.type === "tool-call") {
              send({ type: "tool_call", id: part.toolCallId, name: part.toolName, args: part.input });
            } else if (part.type === "tool-result") {
              send({ type: "tool_result", id: part.toolCallId, name: part.toolName, result: part.output });
              if (CART_TOOLS.has(part.toolName)) send({ type: "cart", cart: await viewCart(user) });
            } else if (part.type === "tool-error") {
              send({ type: "tool_error", id: part.toolCallId, name: part.toolName, error: String((part as any).error ?? "Tool failed") });
            } else if (part.type === "error") {
              send({ type: "error", error: "The model failed. Check the API key or AI Gateway credits." });
            } else if (part.type === "finish") {
              send({ type: "usage", usage: part.totalUsage });
            }
          }
          const responseMessages = await result.responseMessages;
          const newHistory = [...history, { role: "user", content: message }, ...responseMessages];
          send({ type: "done", history: newHistory, cart: await viewCart(user) });
        } catch (err) {
          console.error("Chat stream failed:", err);
          send({ type: "error", error: err instanceof Error ? err.message : "Chat failed" });
        }
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

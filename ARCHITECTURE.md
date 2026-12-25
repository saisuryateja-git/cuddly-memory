# Twiggy Genie architecture

## Overview

```
                    Browser (Next.js client)
   /signup /login /profile /chat  ── cookie (twiggy_token, HttpOnly)
                    │
                    ▼
        Next.js 16 Route Handlers (Vercel)
  ┌───────────────────────────────┬──────────────────────────────┐
  │ /api/auth/* /api/me           │ /api/chat  (AI SDK 7)        │
  │ /api/restaurants /api/cart    │  streamText + tools + NDJSON │
  │ /api/orders /api/eval/token   │  same commerce functions     │
  └───────────────┬───────────────┴──────────────┬───────────────┘
                  │ Bearer token / cookie        │ tools
                  ▼                              ▼
  ┌──────────────────────────────────────────────────────────────┐
  │                    lib/ (business logic)                     │
  │  auth.ts  guardrails.ts  orders.ts  commerce.ts  chat-rules  │
  └──────────────────────────────┬───────────────────────────────┘
                                 │ pg (pool max 3)
                                 ▼
                        Neon Postgres (3000 dishes, 120 restaurants)

  MCP clients (Claude Desktop / Cursor / Inspector)
        │ POST /mcp  Authorization: Bearer <token>
        ▼
  app/mcp/route.ts ── McpServer (stateless streamable HTTP) ── same lib/commerce.ts
```

## Data model (db/schema.sql)

- `users`: id, email (unique, nullable for eval users), password_hash (scrypt salt:hash), diet, allergens[], city, address, lat, lng, budget.
- `api_tokens`: token_hash (SHA-256 primary key), user_id. Raw token is shown once.
- `restaurants`: id, name, city, cuisine, **description** (never sent to the LLM), lat, lng, rating, open_hours ("HH:MM-HH:MM" IST), is_open, price_band.
- `dishes`: id, restaurant_id, name, veg_type (veg/egg/nonveg), jain_friendly, spice_level, allergens[], price, prep_minutes, rating.
- `cart_items`: (user_id, dish_id) primary key, qty 1..20. One restaurant per cart is enforced in code.
- `confirmations`: id, user_id, cart_hash, total, expires_at, used_at.
- `orders`: id, user_id, items jsonb snapshot `{restaurant_id, restaurant, address, eta_minutes, lines[]}`, total, placed_at, cancelled_at.

No schema change was needed for the remaining features: order details live in the `items` jsonb snapshot, so the seeded Neon tables stay untouched.

## Safety and correctness decisions

1. **Guardrails are code, not prompts.** `violations(profile, dish, extra)` returns every reason a dish is unsafe. It runs in `add_to_cart`, `preview_order` and `place_order`.
2. **Request allergens are part of the approval.** "No peanuts" becomes `extra_allergens: ["peanut"]`. `cartHash(lines, address, extraAllergens)` includes them. If `place_order` forgets the list, the hash does not match and placement fails.
3. **Atomic confirmation.** `place_order` starts a transaction, locks the cart rows, rechecks safety and open status, computes the hash, then runs one `UPDATE confirmations SET used_at=now() WHERE id=$1 AND user_id=$2 AND cart_hash=$3 AND total=$4 AND used_at IS NULL AND expires_at>now() RETURNING id`. Only one concurrent call can win. The order insert and cart clear happen in the same transaction.
4. **Second confirmation above Rs 2000.** `preview_order` returns `needs_second_confirmation` with no id until `acknowledge_high_value=true`. Trade-off: an external MCP LLM could set the flag itself. Our web chat ignores the model's flag and sets it only when the history has a high-value preview AND the last user message is a clear "yes".
5. **Chat confirmation gate.** Chat tools run on the server. `place_order` is refused if the last user message is not a clear yes (negative words, edits and "make it two" are rejected by `isAffirmative`), or if `preview_order` ran in the same request. The LLM cannot place an order by itself.
6. **Prompt-injection defence.** No SQL query in `lib/commerce.ts` selects `restaurants.description`. Tool outputs and the system prompt never include it. Injected text in the dataset is unreachable.
7. **Closed restaurants.** Open means `is_open=true` AND current IST time inside `open_hours` (supports hours crossing midnight). Search hides closed restaurants; preview and place refuse them.

## Order lifecycle

`statusAt(placedAt, now)` derives status from elapsed time: PLACED (0-60s), ACCEPTED (60-120s), PREPARING (120-180s), OUT_FOR_DELIVERY (180-240s), DELIVERED (240s+). Cancelled orders show CANCELLED. Cancellation is allowed only before OUT_FOR_DELIVERY, enforced by the same cutoff in code and in the SQL UPDATE. This makes the demo deterministic without a worker or cron.

## Chat architecture

- `POST /api/chat` is stateless on the server. The request carries the user's message and opaque AI SDK model messages (tool calls + results) held by the browser. The server strips any `system` role message from the client history.
- AI SDK 7 `streamText` loops tools (`isStepCount(12)`) and streams parts. The route converts parts into NDJSON events: `text`, `tool_call`, `tool_result`, `tool_error`, `cart`, `usage`, `done`, `error`. The chat page shows tool calls and refreshes the live cart panel on each cart event.
- Provider choice: `GOOGLE_GENERATIVE_AI_API_KEY` -> Gemini, else `GROQ_API_KEY` -> Groq, else Vercel AI Gateway model string (works on Vercel with OIDC, needs gateway credits). `CHAT_MODEL` overrides the model id.
- The system prompt includes the trusted profile and cart snapshot from the database, plus the safety rules. It asks for one short clarifying question when ambiguous and tells the model not to ask which restaurant when the user gives a dish/cuisine/budget that matches.

## Trade-offs

- **Location:** no geocoding service. Signup and eval users use the average lat/lng of restaurants in their city as the delivery point; ETA = prep + haversine distance at 20 km/h. Address text is used for orders.
- **One restaurant per cart:** simpler hash and order snapshot, matches real delivery apps. Removing an item uses `qty: 0`; the REST API has `DELETE /api/cart` to clear.
- **Eval token endpoint:** `/api/eval/token` is open by design so the eval script can create a fresh limited user. Such users have no email/password, cannot use cookie login, and every query still filters by their own user id. Rate limiting is not implemented.
- **Derived order status:** 60 seconds per step is demo-friendly, not realistic. A production app would use restaurant webhooks and stored status transitions.
- **Stateless MCP:** every `/mcp` request creates a server instance; auth is per request. This suits Vercel serverless and avoids session storage.
- **External MCP high-value ack:** documented above; the web chat does not trust the model's ack flag.
- **Cart hash includes price and address:** changing quantity, dish, profile address or request allergens invalidates an old confirmation. Preview invalidates earlier unused confirmations for the user.
- **Open hours:** late-night testing is limited by the dataset hours (10:00-23:00 and 18:00-02:00 IST). At other times search returns no restaurants and orders are refused by design.

## Files

- `lib/guardrails.ts` diet/allergen checks and aliases.
- `lib/orders.ts` pure helpers: cart hash, status timeline, cancel window, open hours, ETA.
- `lib/auth.ts` passwords, tokens, cookies, signup/login/profile.
- `lib/commerce.ts` search, menu, cart, preview, place, track, cancel.
- `lib/chat-rules.ts` pure chat gates and system prompt.
- `app/api/*` REST and chat routes. `app/mcp/route.ts` MCP server. `app/*/page.tsx` UI. `app/nav.tsx` client header that shows Log in / Sign up or the account email + Log out from `/api/me`.
- `scripts/eval.mjs` 40-intent eval. `scripts/smoke.mjs` live non-LLM smoke test.

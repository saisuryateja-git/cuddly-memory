# Twiggy Genie handoff
Due Sun 27 Dec 2026, 11:59 PM IST. Solo. Explain every change to the owner (AI code walkthrough is 50%).
Stack: Next.js (TS), Vercel, Neon Postgres, MCP TypeScript SDK, Vercel AI SDK + Gemini/Groq.
Contract: POST /api/eval/token {diet: veg|jain|eggetarian|nonveg, allergens[], city, budget} -> new user {token}.
/mcp with per-user bearer token. Typed input/output tools: search_restaurants, get_menu, add_to_cart,
view_cart, preview_order (returns confirmation id), place_order (requires it), track_order, cancel_order.
Mandatory, must work live:
M1 signup/login, profile (address, diet, allergens, budget), per-user data
M2 search filters incl. ETA (prep + travel), menus, carts, PLACED>ACCEPTED>PREPARING>OUT_FOR_DELIVERY>DELIVERED, closed restaurants refuse
M3 MCP works in Inspector/Claude Desktop/Cursor
M4 chat: streaming, tool calls, live cart, multi-turn, clarify, preview then wait for "yes"
M5 in code: allergen, diet, re-ask above Rs 2000, ignore injected restaurant text
M6 evals on 25+ intents: success, violations, tool calls, latency, cost in README
Also: ARCHITECTURE.md, README with test logins and AI usage log, no secrets.
Dataset: https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip
Status: done = schema draft, guardrails, order helpers, tests.
Next: Next.js scaffold + deploy, seed, auth, commerce API, MCP, chat UI, evals, docs.
Rules: check violations() and isOpen() in add_to_cart, preview_order, place_order.
Consume confirmation in the order transaction: UPDATE confirmations SET used_at=now() WHERE id=$1 AND user_id=$2
AND cart_hash=$3 AND used_at IS NULL AND expires_at>now() RETURNING *;
Above Rs 2000, preview gives no id until acknowledge_high_value=true (chat server sets it after a second yes;
an external MCP model could set it itself: document this trade-off).
Update: dataset in data/, schema matches it, seed script added. veg_type 'egg' => isEgg; also refuse is_open=false.
Status: /api/eval/token live; /mcp has search_restaurants, get_menu. Next: cart, preview, place, track, cancel.
Status: /api/eval/token live; /mcp has search_restaurants, get_menu. Next: cart, preview, place, track, cancel.
Status: /api/eval/token live; /mcp has search_restaurants, get_menu. Next: cart, preview, place, track, cancel.

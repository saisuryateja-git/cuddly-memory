# Twiggy Genie handoff
Due Sun 27 Dec 2026, 11:59 PM IST. Solo. Explain every change to the owner (AI code walkthrough is 50%).
Stack: Next.js 16 (TS), Vercel, Neon Postgres (pg), MCP TypeScript SDK v1, zod, AI SDK 7 + Gemini/Groq.
Live: https://cuddly-memory-theta.vercel.app

## Status (26 Dec 15:58 IST)
DONE and pushed:
- Schema + 120 restaurants + 3000 dishes seeded in Neon (do NOT run `npm run seed` on live: it drops tables).
- Guardrails in `lib/guardrails.ts`: diet, profile allergens, request allergens (`extra_allergens`) with aliases ("peanuts" -> "peanut"), high-value limit 2000.
- `lib/orders.ts`: cart hash includes lines + address + request allergens; time-based lifecycle PLACED > ACCEPTED > PREPARING > OUT_FOR_DELIVERY > DELIVERED (60s per step); cancel allowed before OUT_FOR_DELIVERY; IST open hours.
- `lib/auth.ts`: signup/login (scrypt), hashed bearer tokens, cookies, profile update, per-user data.
- `lib/commerce.ts`: search filters (cuisine, veg, price, rating, ETA), safe menu, cart, preview (confirmation id, second confirmation above Rs 2000), atomic place_order (consumes confirmation in the order transaction), track, cancel. Closed restaurants refuse preview/place. Restaurant descriptions are never selected.
- REST API: /api/auth/*, /api/me, /api/me/token, /api/restaurants, /api/restaurants/[id]/menu, /api/cart, /api/cart/[dishId], /api/cart/preview, /api/orders, /api/orders/[id], /api/orders/[id]/cancel, /api/eval/token.
- MCP /mcp: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order (typed input/output schemas).
- Web: /, /signup, /login, /profile, /chat (streaming, visible tool calls, live cart panel, multi-turn history, server-gated yes before order, one clarifying question prompt).
- Eval script `scripts/eval.mjs` (40 intents: success, constraint violations, avg tool calls, latency, tokens, estimated cost) and non-LLM smoke test `scripts/smoke.mjs` (30/30 passed live on 26 Dec).
- Demo accounts live: demo.veg@twiggy.test / demo.nonveg@twiggy.test, password `TwiggyDemo123!` (test only).
- README.md and ARCHITECTURE.md written.

DONE (26 Dec 14:35 IST):
- Live LLM key is set in Vercel (`GROQ_API_KEY`). Groq shut down `llama-3.3-70b-versatile` on 16 Aug 2026, so the Groq default is now `openai/gpt-oss-120b` (commit 73f6117).
- Live chat verified with curl: streaming text works, and a tool call (`search_restaurants`) ran and returned a result.
- `npm run smoke` against live at 14:30 IST (open hours): 30/30 passed, including preview confirmation id and wrong-id refusal.
- Live order lifecycle (REST, open hours): 12/12 passed. Search -> menu -> cart -> preview -> place -> listed (PLACED) -> track -> cancel -> CANCELLED. Confirmation reuse refused, second cancel refused.
- Groq free tier now allows only 10 requests/min, 100 requests/day and 200K tokens/day (org-wide). One eval intent used ~37K input tokens, so the 40-intent eval cannot finish on Groq in a day.
- Gemini default changed to `gemini-3.5-flash-lite` (`gemini-2.5-flash` is deprecated and now routes there). Gemini has a free tier for this model; the chat route already uses Gemini first when `GOOGLE_GENERATIVE_AI_API_KEY` is present.
- Eval script gained `--gap` (pause after each chat turn) and `--retries` (retry a rate-limited turn).

DONE (26 Dec 15:58 IST):
- Gemini key added to Vercel Production as `GOOGLE_GENERATIVE_AI_API_KEY`. Live chat now uses `gemini-3.5-flash-lite`; checked with curl (streaming text + tool calls).
- Full 40-intent eval run on the live URL (`--concurrency=1 --gap=8000 --retries=4`, 15:24-15:54 IST): 33/40 pass (82.5%), 0 constraint violations, avg 4.1 tool calls, avg 6.0 s per intent, 593,936 input / 6,575 output tokens, est. $0.1946 total ($0.0049/intent at Gemini list price; free tier = $0). Raw JSON in `eval-results.json`.
- 7 fails, all explained in README "Eval results": #4, #5, #15, #29 model behavior (cart changed instead of asking; alternatives offered instead of cart + confirmation); #20, #34 impossible ask (no dessert under Rs 150 in Mumbai/Hyderabad); #40 free-tier rate-limit empty reply (passed in an earlier run).
- Eval checker fixes: refusal regex accepts "don't serve" and "how about"; high-value check no longer says "order placed after first yes" when no prompt was sent.
- README (M4, M6, Eval results, Known limits, AI log) and HANDOFF updated; eval-results.json committed.

OPEN / NEXT:
0. Prompt improvement pushed (commit 5f4af3a, 26 Dec 16:35 IST): ambiguous ask with empty cart must not touch the cart (rule 10); a missing or blocked dish now leads to the closest safe replacement added to the cart plus a preview, instead of a list of options (rules 11-12). Target: #4, #5, #15, #20, #29, #34. Rerun of the 7 fails was NOT done: the Gemini free tier daily cap (500 requests/day for `gemini-3.5-flash-lite`) was reached at about 16:35 IST on 26 Dec; it resets about 13:35 IST on 27 Dec. Until then live chat returns `The model failed` (the same error text also showed the quota message). After the reset, run:
   npm run eval -- --base=https://cuddly-memory-theta.vercel.app --ids=4,5,15,20,29,34,40 --concurrency=1 --gap=8000 --retries=4 --json=/tmp/eval-7.json
   Then run the full 40 intents and update README + eval-results.json.
1. Optional: browser check of /chat with a preview + yes during open hours.
2. Note: Gemini free tier has a low per-minute limit and a 500 requests/day cap. One agent turn with tool calls uses several requests, so a 40-intent eval plus demos can use a full day. Normal demo chat works after the daily reset, or add a paid Gemini key or a second provider key.

## Safety contract (enforced in code)
- Every cart line is checked with `violations(user, dish, extra)` in add_to_cart, preview_order and place_order.
- `extra_allergens` from the request is part of the confirmation cart hash, so place_order fails if it is omitted.
- Confirmation: own user + unused + unexpired + hash + total, consumed by one UPDATE inside the order transaction.
- Above Rs 2000: preview returns `needs_second_confirmation` with no id until called with `acknowledge_high_value=true`.
  Trade-off: an external MCP model can set that flag itself; in our web chat the server sets it only after a previous high-value preview and a clear "yes".
- Restaurant descriptions are never selected or sent to the LLM. Prompt injections in data are ignored.
- One restaurant per cart.
- Chat server blocks place_order unless the last user message is a clear "yes" and not the same turn as preview.

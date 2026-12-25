import { userFromRequest } from "../../../lib/auth.ts";
import { listOrders, placeOrder } from "../../../lib/commerce.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../lib/http.ts";

export async function GET(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json({ orders: await listOrders(user) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json({ order: await placeOrder(user, await readJson(req)) }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

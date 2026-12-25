import { userFromRequest } from "../../../lib/auth.ts";
import { addToCart, clearCart, viewCart } from "../../../lib/commerce.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../lib/http.ts";

export async function GET(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json(await viewCart(user));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json(await addToCart(user, await readJson(req)));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json(await clearCart(user));
  } catch (err) {
    return errorResponse(err);
  }
}

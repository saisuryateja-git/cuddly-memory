import { userFromRequest } from "../../../../lib/auth.ts";
import { addToCart } from "../../../../lib/commerce.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../../lib/http.ts";

export async function PATCH(req: Request, ctx: { params: Promise<{ dishId: string }> }) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const { dishId } = await ctx.params;
    const body = (await readJson(req)) ?? {};
    return json(await addToCart(user, { ...body, dish_id: dishId }));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ dishId: string }> }) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const { dishId } = await ctx.params;
    return json(await addToCart(user, { dish_id: dishId, qty: 0 }));
  } catch (err) {
    return errorResponse(err);
  }
}

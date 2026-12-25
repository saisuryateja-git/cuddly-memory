import { userFromRequest } from "../../../../../lib/auth.ts";
import { getMenu, getRestaurant } from "../../../../../lib/commerce.ts";
import { errorResponse, json, UNAUTHORIZED } from "../../../../../lib/http.ts";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const { id } = await ctx.params;
    const restaurant = await getRestaurant(user, id);
    if (!restaurant) return json({ error: "Restaurant not found." }, 404);
    return json({ restaurant, dishes: await getMenu(user, id) });
  } catch (err) {
    return errorResponse(err);
  }
}

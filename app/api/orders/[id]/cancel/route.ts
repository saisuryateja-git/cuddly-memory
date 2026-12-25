import { userFromRequest } from "../../../../../lib/auth.ts";
import { cancelOrder } from "../../../../../lib/commerce.ts";
import { errorResponse, json, UNAUTHORIZED } from "../../../../../lib/http.ts";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const { id } = await ctx.params;
    return json({ order: await cancelOrder(user, id) });
  } catch (err) {
    return errorResponse(err);
  }
}

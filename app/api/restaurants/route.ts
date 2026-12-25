import { userFromRequest } from "../../../lib/auth.ts";
import { searchRestaurants } from "../../../lib/commerce.ts";
import { UserError } from "../../../lib/errors.ts";
import { errorResponse, json, UNAUTHORIZED } from "../../../lib/http.ts";

export async function GET(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const params = new URL(req.url).searchParams;
    const num = (name: string) => {
      const v = params.get(name);
      if (v === null || v === "") return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) throw new UserError(`${name} must be a number.`, 400);
      return n;
    };
    const veg = params.get("veg") ?? params.get("veg_only");
    const restaurants = await searchRestaurants(user, {
      cuisine: params.get("cuisine") ?? undefined,
      veg_only: veg === "true" || veg === "1" ? true : undefined,
      max_price: num("max_price"), min_rating: num("min_rating"), max_eta: num("max_eta"),
    });
    return json({ restaurants });
  } catch (err) {
    return errorResponse(err);
  }
}

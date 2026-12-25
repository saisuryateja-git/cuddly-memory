import { userFromRequest } from "../../../../lib/auth.ts";
import { previewOrder } from "../../../../lib/commerce.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../../lib/http.ts";

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json(await previewOrder(user, (await readJson(req)) ?? {}));
  } catch (err) {
    return errorResponse(err);
  }
}

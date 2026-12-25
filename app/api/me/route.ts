import { publicUser, updateProfile, userFromRequest } from "../../../lib/auth.ts";
import { errorResponse, json, readJson, UNAUTHORIZED } from "../../../lib/http.ts";

export async function GET(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json({ user: publicUser(user) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    return json({ user: await updateProfile(user, await readJson(req)) });
  } catch (err) {
    return errorResponse(err);
  }
}

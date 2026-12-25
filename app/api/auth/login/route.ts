import { authCookie, login } from "../../../../lib/auth.ts";
import { errorResponse, json, readJson } from "../../../../lib/http.ts";

export async function POST(req: Request) {
  try {
    const result = await login(await readJson(req));
    return json(result, 200, { "Set-Cookie": authCookie(result.token) });
  } catch (err) {
    return errorResponse(err);
  }
}

import { authCookie, signup } from "../../../../lib/auth.ts";
import { errorResponse, json, readJson } from "../../../../lib/http.ts";

export async function POST(req: Request) {
  try {
    const result = await signup(await readJson(req));
    return json(result, 201, { "Set-Cookie": authCookie(result.token) });
  } catch (err) {
    return errorResponse(err);
  }
}

import { clearAuthCookie, logout } from "../../../../lib/auth.ts";
import { errorResponse, json } from "../../../../lib/http.ts";

export async function POST(req: Request) {
  try {
    await logout(req);
    return json({ ok: true }, 200, { "Set-Cookie": clearAuthCookie() });
  } catch (err) {
    return errorResponse(err);
  }
}

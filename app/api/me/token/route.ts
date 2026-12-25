import { createToken, userFromRequest } from "../../../../lib/auth.ts";
import { errorResponse, json, UNAUTHORIZED } from "../../../../lib/http.ts";

// Creates a new bearer token for MCP clients. Shown once to the logged-in user.
export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return UNAUTHORIZED();
    const token = await createToken(user.id);
    return json({ token }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

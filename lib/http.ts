import { UserError } from "./errors.ts";

export function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(data, { status, headers });
}

export async function readJson(req: Request): Promise<any> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

// Converts a thrown error into a JSON response. Unknown errors are logged, not leaked.
export function errorResponse(err: unknown) {
  if (err instanceof UserError) return json({ error: err.message }, err.status);
  console.error("Unhandled API error:", err);
  return json({ error: "Internal server error" }, 500);
}

export const UNAUTHORIZED = () => json({ error: "Please log in first." }, 401);

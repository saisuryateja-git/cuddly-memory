import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { getMenu, searchRestaurants, userFromToken } from "../../lib/commerce.ts";

const reply = (data: Record<string, unknown>) =>
  ({ content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data });

function buildServer(user: any) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  server.registerTool("search_restaurants", {
    description: "Find open restaurants in the user's city with food safe for their diet and allergies.",
    inputSchema: { cuisine: z.string().optional(), veg_only: z.boolean().optional(),
      max_price: z.number().optional(), min_rating: z.number().optional(), max_eta: z.number().optional() },
    outputSchema: { restaurants: z.array(z.object({ id: z.string(), name: z.string(), cuisine: z.string(),
      rating: z.number(), eta_minutes: z.number() })) },
  }, async (filters) => reply({ restaurants: await searchRestaurants(user, filters) }));

  server.registerTool("get_menu", {
    description: "List the dishes at a restaurant that are safe for this user.",
    inputSchema: { restaurant_id: z.string() },
    outputSchema: { dishes: z.array(z.object({ id: z.string(), name: z.string(), price: z.number(),
      veg_type: z.string(), spice_level: z.number(), allergens: z.array(z.string()),
      eta_minutes: z.number(), open: z.boolean() })) },
  }, async ({ restaurant_id }) => reply({ dishes: await getMenu(user, restaurant_id) }));
  return server;
}

// Stateless: every request is authenticated and gets its own server, which suits Vercel.
async function handle(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const user = token && (await userFromToken(token));
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildServer(user).connect(transport);
  return transport.handleRequest(req);
}

export const POST = handle;

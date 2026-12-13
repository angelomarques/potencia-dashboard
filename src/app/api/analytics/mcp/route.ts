import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { daisyRateLimit } from "@/lib/daisy/ratelimit";
import { env } from "@/env";
import { authenticateOwnerMcpRequest } from "@/lib/mcps/auth";
import { createAnalyticsMcpServer } from "@/lib/analytics/mcp/server";
import { findUserIdByEmail } from "@/lib/analytics/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request): Promise<Response> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1";
  const rl = await daisyRateLimit(`analytics:${ip}`, "inbound");
  if (!rl.ok) {
    return Response.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: rl.retryAfter ? { "Retry-After": String(rl.retryAfter) } : {},
      },
    );
  }

  const auth = await authenticateOwnerMcpRequest({
    authHeader: req.headers.get("authorization"),
    legacyEnvToken: env.ANALYTICS_MCP_TOKEN,
    legacyOwnerEmail: env.ANALYTICS_MCP_OWNER_EMAIL,
    lookupUserId: findUserIdByEmail,
    notConfiguredCode: "analytics_mcp_not_configured",
  });
  if (!auth.ok) {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: auth.code }, id: null },
      {
        status: auth.status,
        headers: {
          ...(auth.status === 401
            ? { "WWW-Authenticate": 'Bearer realm="analytics-mcp"' }
            : {}),
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (req.method === "GET" || req.method === "DELETE") {
    return Response.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed" },
        id: null,
      },
      { status: 405, headers: { Allow: "POST" } },
    );
  }

  const server = createAnalyticsMcpServer(auth.actor);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void transport.close();
    void server.close();
  }
}

export { handle as GET, handle as POST, handle as DELETE };

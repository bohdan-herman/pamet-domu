import { handleMcpRequest } from "@/features/mcp/server";
import { getEnv } from "@/server/platform/env";
import { errorResponse } from "@/server/platform/http";

// MCP over stateless Streamable HTTP (ADR 0010): POST only; GET and DELETE
// (2025 session operations) answer 405 while the endpoint is on.
export const POST = handleMcpRequest;

function methodNotAllowed(): Response {
  if (getEnv().MCP_OAUTH !== "on") return errorResponse("not_found");
  return new Response(null, {
    status: 405,
    headers: { Allow: "POST", "Cache-Control": "no-store" },
  });
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;

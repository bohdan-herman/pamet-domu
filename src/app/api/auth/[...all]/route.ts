import { handleOAuthRequest } from "@/features/mcp/oauth-routes";

// Better Auth's OAuth endpoints only (allowlisted, MCP_OAUTH=on); 404 otherwise.
export const GET = handleOAuthRequest;
export const POST = handleOAuthRequest;

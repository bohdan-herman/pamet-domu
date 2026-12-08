import { handleOAuthRequest } from "@/features/mcp/oauth-routes";

// RFC 8414 / RFC 9728 discovery for the MCP OAuth server (MCP_OAUTH=on).
export const GET = handleOAuthRequest;

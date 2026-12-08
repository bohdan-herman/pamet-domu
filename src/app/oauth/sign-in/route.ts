import { startOAuthSignIn } from "@/features/mcp/oauth-routes";

// Better Auth's loginPage for the MCP OAuth server (MCP_OAUTH=on).
export const GET = startOAuthSignIn;

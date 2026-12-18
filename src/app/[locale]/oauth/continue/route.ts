import { continueOAuth } from "@/features/mcp/oauth-routes";

// After sign-in during an MCP authorization: resume it.
export async function GET(request: Request, { params }: RouteContext<"/[locale]/oauth/continue">) {
  return continueOAuth(request, (await params).locale);
}

import "server-only";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/server/validators/cf-worker";
import { z } from "zod";
import { MCP_READ_SCOPE } from "@/server/auth/better-auth";
import { AccessError, requireMcpMember } from "@/server/auth/guards";
import { getOAuthServerAuth } from "@/server/auth/session";
import { getBuildingSummary } from "@/server/dal/buildings";
import { getEnv } from "@/server/platform/env";
import { errorResponse } from "@/server/platform/http";

/** What the access token carries (ADR 0010): the user, the client, one building. */
const Claims = z.object({
  sub: z.uuid(),
  azp: z.string().min(1),
  scope: z.string().default(""),
  building_id: z.uuid(),
});

const WhoAmI = z.object({
  userId: z.uuid(),
  clientId: z.string(),
  scopes: z.array(z.string()),
  building: z.object({ id: z.uuid(), name: z.string(), unitCount: z.number().int() }),
  role: z.enum(["board", "owner"]),
});

/**
 * POST /mcp (ADR 0010; M1.7 spike): a stateless MCP endpoint whose only tool,
 * `whoami`, proves the path every M6 tool will take — the bearer token is
 * verified in-process (signature, `iss`, `aud` = MCP_RESOURCE_URL, expiry,
 * scope), the membership is loaded live for the token's building, and the
 * data comes through the DAL under RLS with the user's signed context.
 */
export async function handleMcpRequest(request: Request): Promise<Response> {
  const auth = getOAuthServerAuth();
  const resource = getEnv().MCP_RESOURCE_URL;
  if (!auth || !resource) return errorResponse("not_found");
  return requireMcpAuth(auth, (req, payload) => serveMcp(req, payload), {
    resource,
    requiredScopes: [MCP_READ_SCOPE],
  })(request);
}

async function serveMcp(request: Request, payload: unknown): Promise<Response> {
  const claims = Claims.safeParse(payload);
  if (!claims.success) return errorResponse("forbidden");
  const { sub, azp, scope, building_id: buildingId } = claims.data;

  let member;
  try {
    member = await requireMcpMember(sub, buildingId); // live: a removed member is refused at once
  } catch (error) {
    if (error instanceof AccessError) return errorResponse("not_found");
    throw error;
  }

  const handler = createMcpHandler(() => {
    const server = new McpServer(
      { name: "pamet-domu", version: "0.1.0" },
      { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
    );
    server.registerTool(
      "whoami",
      {
        title: "Who am I",
        description: "The signed-in member, the building this connection is bound to and its role.",
        outputSchema: WhoAmI,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async () => {
        const building = await getBuildingSummary(member);
        if (!building) throw new AccessError("not_found");
        const result = WhoAmI.parse({
          userId: member.userId,
          clientId: azp,
          scopes: scope.split(" ").filter(Boolean),
          building: { id: building.id, name: building.name, unitCount: building.unitCount },
          role: member.role,
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result,
        };
      },
    );
    return server;
  });
  return handler.fetch(request);
}

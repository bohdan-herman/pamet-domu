import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { z } from "zod";
import { createRequestDb } from "@/server/db/client";
import { authDatabase, getEnv } from "@/server/platform/env";
import { findActiveMembership } from "@/server/dal/memberships";
import { createAuth, createOAuthServerAuth, type Auth, type OAuthServerAuth } from "./better-auth";

/** The Better Auth instance of the current request (auth_svc connection). */
export const getAuth = cache((): Auth => {
  const env = getEnv();
  return createAuth({
    db: createRequestDb(authDatabase(env).url),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
  });
});

/**
 * The instance with the OAuth server for MCP, or null while MCP_OAUTH is off
 * (then its routes answer 404). `buildingId` is set only by the consent action.
 */
export const getOAuthServerAuth = cache((buildingId?: string): OAuthServerAuth | null => {
  const env = getEnv();
  if (env.MCP_OAUTH !== "on" || !env.MCP_RESOURCE_URL) return null;
  return createOAuthServerAuth({
    db: createRequestDb(authDatabase(env).url),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    resource: env.MCP_RESOURCE_URL,
    buildingId,
    isMember: async (userId, id) => (await findActiveMembership({ userId }, id)) !== null,
  });
});

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
}

const SessionUserSchema = z.object({ id: z.uuid(), email: z.string(), name: z.string() });

/**
 * The signed-in user, validated against auth_sessions on every request
 * (never trusted from the cookie alone, never from proxy-level checks).
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = SessionUserSchema.parse(session.user);
  return { userId: user.id, email: user.email, name: user.name };
});

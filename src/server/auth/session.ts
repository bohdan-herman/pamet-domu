import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { z } from "zod";
import { createDb } from "@/server/db/client";
import { authDatabase, getEnv } from "@/server/platform/env";
import { createAuth, type Auth } from "./better-auth";

/** The Better Auth instance of the current request (auth_svc connection). */
export const getAuth = cache((): Auth => {
  const env = getEnv();
  return createAuth({
    db: createDb(authDatabase(env).url),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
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

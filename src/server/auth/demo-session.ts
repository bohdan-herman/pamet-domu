import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

/**
 * Sessions for the demo's persona users (M7.2, US-17). Persona users have
 * no password and no account row, so nobody can sign in as one: the only
 * way in is this endpoint, which is server-only (never on the HTTP router)
 * and is called by the demo start and the persona switch after they have
 * authorised the switch themselves. It ends the caller's current session
 * (the previous persona) and opens one for the new persona; the session
 * cookie is written by nextCookies(), as for every other sign-in.
 */
export const demoSession = () =>
  ({
    id: "demo-session",
    endpoints: {
      demoSignIn: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.uuid() }) },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!user) throw new APIError("NOT_FOUND");
          const current = await getSessionFromCtx(ctx, { disableRefresh: true });
          if (current) await ctx.context.internalAdapter.deleteSession(current.session.token);
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;

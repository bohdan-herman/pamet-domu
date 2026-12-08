import "server-only";
import { cookies } from "next/headers";
import { normalizeInviteCode } from "@/lib/invite-code";
import { getEnv } from "@/server/platform/env";

/**
 * The invite code a visitor is holding, between scanning the QR and joining
 * (possibly across sign-up). It travels in an HttpOnly cookie and in the URL
 * fragment of the QR link — never in a path or query string, which would
 * put a bearer code into request logs.
 */
const MAX_AGE_SECONDS = 30 * 60;

const cookieName = (secure: boolean) => (secure ? "__Host-pd-invite" : "pd-invite");
const isSecure = () => getEnv().BETTER_AUTH_URL.startsWith("https://");

export async function holdInviteCode(code: string): Promise<void> {
  const secure = isSecure();
  (await cookies()).set(cookieName(secure), code, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function heldInviteCode(): Promise<string | null> {
  const value = (await cookies()).get(cookieName(isSecure()))?.value;
  return value ? normalizeInviteCode(value) : null;
}

export async function dropInviteCode(): Promise<void> {
  (await cookies()).delete(cookieName(isSecure()));
}

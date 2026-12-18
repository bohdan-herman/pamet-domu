"use server";

import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/form-state";
import { requireUser } from "@/server/auth/guards";
import { revokeOAuthGrant } from "@/server/auth/oauth-grants";
import { getOAuthServerAuth } from "@/server/auth/session";
import { revokeMcpConnection, saveMcpConnection } from "@/server/dal/mcp-connections";
import { findActiveMembership } from "@/server/dal/memberships";
import { getEnv } from "@/server/platform/env";
import {
  asLocale,
  failure,
  guarded,
  localeOf,
  typedFailure,
  typedGuarded,
  type ActionFailure,
} from "@/features/shared/action";
import { grantedScopes, requestedScopes } from "./scopes";

const ConsentInput = z.object({
  oauthQuery: z.string().min(1).max(8000),
  decision: z.enum(["allow", "deny"]),
  buildingId: z.uuid().optional(),
  write: z.literal("on").optional(),
});

/**
 * The consent screen's answer (04-screens § 15, ADR 0010). Allowing binds the
 * grant to one building the person is a member of now; the OAuth server
 * stores it as the consent's reference id and puts it into the token. The
 * grant is recorded as the member's connection first (Settings lists and
 * revokes it; /mcp refuses tokens without it), with the scopes she chose:
 * reading always, creating requests only when ticked.
 */
export async function consentAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = ConsentInput.safeParse({
    oauthQuery: formData.get("oauthQuery"),
    decision: formData.get("decision"),
    buildingId: formData.get("buildingId") || undefined,
    write: formData.get("write") || undefined,
  });
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Errors" });
    return failure(locale, "invalid", { fields: { buildingId: t("buildingRequired") } });
  }
  const { oauthQuery, decision, buildingId } = input.data;
  const allow = decision === "allow";
  const query = new URLSearchParams(oauthQuery);
  const scopes = grantedScopes(requestedScopes(query), input.data.write === "on");

  const result = await guarded(locale, async () => {
    const user = await requireUser();
    if (!(await verifyOAuthQueryParams(oauthQuery, getEnv().BETTER_AUTH_SECRET))) {
      return failure(locale, "invalid");
    }
    if (allow) {
      if (!buildingId) {
        const t = await getTranslations({ locale, namespace: "Errors" });
        return failure(locale, "invalid", { fields: { buildingId: t("buildingRequired") } });
      }
      if (!(await findActiveMembership(user, buildingId))) return failure(locale, "not_found");
    }
    const auth = getOAuthServerAuth(allow ? buildingId : undefined);
    if (!auth) return failure(locale, "not_found");
    const requestHeaders = new Headers(await headers());
    if (allow && buildingId) {
      if (scopes.length === 0) return failure(locale, "invalid");
      const clientId = query.get("client_id") ?? "";
      // The name shown in Settings comes from the provider, never from the form.
      const client = await auth.api
        .getOAuthClientPublic({ query: { client_id: clientId }, headers: requestHeaders })
        .catch(() => null);
      if (!client) return failure(locale, "invalid");
      await saveMcpConnection(user, {
        buildingId,
        clientId,
        clientName: (client.client_name ?? "").slice(0, 200),
        scopes,
      });
    }
    const { url } = await auth.api.oauth2Consent({
      body: {
        accept: allow,
        oauth_query: oauthQuery,
        ...(allow ? { scope: scopes.join(" ") } : {}),
      },
      headers: requestHeaders,
    });
    return url;
  });
  if (typeof result !== "string") return result;
  redirect(result);
}

const DisconnectInput = z.object({ connectionId: z.uuid() });

/**
 * [Odpojit] in Settings → Connected assistants (US-16, threat model AC10):
 * the connection is marked revoked (the next /mcp call is refused), then
 * the OAuth grant goes too (refresh tokens revoked, consent forgotten), so
 * the assistant has to ask the member again.
 */
export async function disconnectAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = DisconnectInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  const t = await getTranslations({ locale, namespace: "Connections" });
  return typedGuarded(locale, async () => {
    const user = await requireUser();
    const revoked = await revokeMcpConnection(user, input.data.connectionId);
    if (!revoked) return typedFailure(locale, "not_found");
    const auth = getOAuthServerAuth();
    if (auth) await revokeOAuthGrant(auth, { userId: user.userId, ...revoked });
    revalidatePath(`/${locale}/b`, "layout");
    return { ok: true as const, message: t("disconnected") };
  });
}

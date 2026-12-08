"use server";

import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/form-state";
import { requireUser } from "@/server/auth/guards";
import { getOAuthServerAuth } from "@/server/auth/session";
import { findActiveMembership } from "@/server/dal/memberships";
import { getEnv } from "@/server/platform/env";
import { failure, guarded, localeOf } from "@/features/shared/action";

const ConsentInput = z.object({
  oauthQuery: z.string().min(1).max(8000),
  decision: z.enum(["allow", "deny"]),
  buildingId: z.uuid().optional(),
});

/**
 * The consent screen's answer (04-screens § 15, ADR 0010). Allowing binds the
 * grant to one building the person is a member of now; the OAuth server
 * stores it as the consent's reference id and puts it into the token.
 */
export async function consentAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = ConsentInput.safeParse({
    oauthQuery: formData.get("oauthQuery"),
    decision: formData.get("decision"),
    buildingId: formData.get("buildingId") || undefined,
  });
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Errors" });
    return failure(locale, "invalid", { fields: { buildingId: t("buildingRequired") } });
  }
  const { oauthQuery, decision, buildingId } = input.data;
  const allow = decision === "allow";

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
    const { url } = await auth.api.oauth2Consent({
      body: { accept: allow, oauth_query: oauthQuery },
      headers: new Headers(await headers()),
    });
    return url;
  });
  if (typeof result !== "string") return result;
  redirect(result);
}

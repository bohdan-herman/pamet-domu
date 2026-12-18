"use server";

import { typesetText } from "@/lib/typeset";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { demoPersona, personaOf, personaTarget } from "@/lib/demo";
import { requireMember } from "@/server/auth/guards";
import { getAuth } from "@/server/auth/session";
import { asLocale, typedFailure, typedGuarded, type ActionFailure } from "@/features/shared/action";
import { SwitchPersonaInput } from "./schemas";

/**
 * "Přepnout osobu" (C§26, US-17): the visitor becomes another persona of
 * the same demo copy. Allowed only to a persona of that copy and only to
 * one of its personas; anything else is `not_found`. The demo sign-in ends
 * the current session and opens the new one (demo-session.ts).
 */
export async function switchPersonaAction(
  raw: unknown,
): Promise<{ ok: true; href: string; message: string } | ActionFailure> {
  const input = SwitchPersonaInput.safeParse(raw);
  const locale = asLocale(input.success ? input.data.locale : undefined);
  if (!input.success) return typedFailure(locale, "invalid");
  const { buildingId, persona, from } = input.data;
  return typedGuarded(locale, async () => {
    const viewer = await requireMember(buildingId);
    const target = viewer.demo?.personas.find((p) => p.key === persona);
    if (!viewer.demo || !target || personaOf(viewer.demo, viewer.userId) === null) {
      return typedFailure(locale, "not_found");
    }
    if (target.userId !== viewer.userId) {
      await getAuth().api.demoSignIn({
        body: { userId: target.userId },
        headers: await headers(),
      });
    }
    const who = demoPersona(persona);
    const t = await getTranslations({ locale, namespace: "Demo" });
    return {
      ok: true as const,
      href: personaTarget(from, `/${locale}/b/${buildingId}`, who.role),
      // The persona's own title, so Jana is "vlastnice" (design review M8, m-8).
      message: typesetText(
        locale,
        t("switched", { name: who.name, title: t(`persona.${persona}.title`) }),
      ),
    };
  });
}

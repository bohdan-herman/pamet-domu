import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { DEMO_PERSONAS, DEMO_START_PERSONA, personaOf, type DemoCopyState } from "@/lib/demo";
import { typesetText } from "@/lib/typeset";
import type { PersonaRow } from "./components/demo-chrome";

/** The persona rows of a copy as the viewer sees them (C§26, 04-screens § 2). */
export async function personaRows(
  locale: Locale,
  copy: DemoCopyState,
  viewerId: string,
): Promise<PersonaRow[]> {
  const t = await getTranslations({ locale, namespace: "Demo" });
  const current = personaOf(copy, viewerId);
  return DEMO_PERSONAS.filter((persona) => copy.personas.some((p) => p.key === persona.key)).map(
    (persona) => ({
      key: persona.key,
      name: persona.name,
      title: typesetText(locale, t(`persona.${persona.key}.title`)),
      sees: typesetText(locale, t(`persona.${persona.key}.sees`)),
      ...(persona.key === DEMO_START_PERSONA ? { hint: t("phoneHint") } : {}),
      current: persona.key === current,
    }),
  );
}

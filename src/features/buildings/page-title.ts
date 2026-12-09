import "server-only";
import type { Locale } from "@/i18n/routing";
import { typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";

/**
 * "‹Screen› – Dům U Tří lip" (04-screens, global rules); the layout adds
 * "– Paměť domu". The building comes with the cached viewer: no query here.
 */
export async function buildingPageTitle(
  locale: Locale,
  buildingId: string,
  screen: string,
): Promise<string> {
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  return typesetText(locale, `${screen} – ${viewer.building.name}`);
}

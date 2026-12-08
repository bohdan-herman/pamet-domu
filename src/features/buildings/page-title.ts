import "server-only";
import type { Locale } from "@/i18n/routing";
import { typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { getBuildingSummary } from "@/server/dal/buildings";

/** "‹Screen› – Dům U Tří lip" (04-screens, global rules); the layout adds "– Paměť domu". */
export async function buildingPageTitle(
  locale: Locale,
  buildingId: string,
  screen: string,
): Promise<string> {
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const building = await getBuildingSummary(viewer);
  return typesetText(locale, building ? `${screen} – ${building.name}` : screen);
}

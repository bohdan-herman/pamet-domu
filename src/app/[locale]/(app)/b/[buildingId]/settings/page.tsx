import { redirect } from "next/navigation";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

export default async function SettingsIndex({
  params,
}: PageProps<"/[locale]/b/[buildingId]/settings">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}/settings`);
  redirect(`/${locale}/b/${buildingId}/settings/${viewer.role === "board" ? "members" : "units"}`);
}

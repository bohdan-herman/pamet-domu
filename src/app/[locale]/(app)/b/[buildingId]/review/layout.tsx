import { pageLocale } from "@/i18n/locale";
import { boardOnPage } from "@/server/auth/pages";

/**
 * Board only, decided here, above `loading.tsx`: once the loading state
 * streams the status is 200, so an owner would get the not-found page with
 * a 200 instead of a 404. The pages check again (the guard is cached per
 * request) and Postgres refuses regardless.
 */
export default async function ReviewLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]/review">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  await boardOnPage(locale, buildingId, `/${locale}/b/${buildingId}/review`);
  return children;
}

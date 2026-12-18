import { getTranslations } from "next-intl/server";
import { NavLink } from "@/components/nav-link";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

/**
 * Settings (04-screens § 14, design review M1, m-4): one page title, the
 * sections as tabs under it (C§7). Owners have three: AI usage (their
 * default, design review M8 m-4), connected assistants (M6) and their units.
 */
export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]/settings">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}/settings`);
  const t = await getTranslations({ locale, namespace: "Nav" });
  const base = `/${locale}/b/${buildingId}/settings`;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("settings")}</h1>
      <nav
        aria-label={t("settingsSections")}
        className="-mt-2 flex gap-5 overflow-x-auto border-b border-line"
      >
        {(viewer.role === "board"
          ? [
              { href: `${base}/members`, label: t("members") },
              { href: `${base}/units`, label: t("units") },
              { href: `${base}/invites`, label: t("invites") },
              { href: `${base}/usage`, label: t("usage") },
              { href: `${base}/connections`, label: t("connections") },
            ]
          : [
              { href: `${base}/usage`, label: t("usage") },
              { href: `${base}/connections`, label: t("connections") },
              { href: `${base}/units`, label: t("units") },
            ]
        ).map((s) => (
          <NavLink key={s.href} href={s.href} className="tab shrink-0">
            {s.label}
          </NavLink>
        ))}
      </nav>
      {children}
    </div>
  );
}

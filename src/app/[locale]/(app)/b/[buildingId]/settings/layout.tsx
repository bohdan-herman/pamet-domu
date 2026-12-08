import { getTranslations } from "next-intl/server";
import { NavLink } from "@/components/nav-link";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

/** Settings: section tabs (C§7) and the account block (sign-out on every width). */
export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]/settings">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}/settings`);
  const t = await getTranslations({ locale, namespace: "Nav" });
  const base = `/${locale}/b/${buildingId}/settings`;
  const sections =
    viewer.role === "board"
      ? [
          { href: `${base}/members`, label: t("members") },
          { href: `${base}/units`, label: t("units") },
          { href: `${base}/invites`, label: t("invites") },
        ]
      : [{ href: `${base}/units`, label: t("units") }];

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label={t("settingsSections")}
        className="flex gap-5 overflow-x-auto border-b border-line"
      >
        {sections.map((s) => (
          <NavLink key={s.href} href={s.href} className="tab shrink-0">
            {s.label}
          </NavLink>
        ))}
      </nav>
      {children}
      <section
        aria-labelledby="account"
        className="mt-6 flex flex-col items-start gap-3 border-t border-line pt-6"
      >
        <h2 id="account" className="text-title font-semibold">
          {t("account")}
        </h2>
        <p className="text-sm text-ink-muted">{t("signedInAs", { email: viewer.email })}</p>
        <SignOutButton locale={locale} label={t("signOut")} variant="button" />
      </section>
    </div>
  );
}

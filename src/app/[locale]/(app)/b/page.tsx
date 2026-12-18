import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";
import { userOnPage } from "@/server/auth/pages";
import { listMyBuildings } from "@/server/dal/buildings";

export async function generateMetadata({ params }: PageProps<"/[locale]/b">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Buildings" });
  return { title: t("listTitle") };
}

// Where sign-in lands: one building → straight in; none → "no building" (04-screens § 17).
export default async function BuildingsPage({ params, searchParams }: PageProps<"/[locale]/b">) {
  const locale = await pageLocale(params);
  const user = await userOnPage(locale, `/${locale}/b`);
  const buildings = await listMyBuildings(user);
  const choose = (await searchParams).choose !== undefined;
  const only = buildings[0];
  if (buildings.length === 1 && only && !choose) redirect(`/${locale}/b/${only.id}`);
  const t = await getTranslations({ locale, namespace: "Buildings" });
  const nav = await getTranslations({ locale, namespace: "Nav" });

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} inApp />}>
      <main id="content" className={`${pageMainClass} py-10 md:py-16`}>
        {buildings.length === 0 ? (
          <div className="flex max-w-reading flex-col gap-2">
            <h1 className="text-heading font-semibold md:text-page">{t("noneTitle")}</h1>
            <p className="text-ink-muted">{t("noneBody")}</p>
            <p className="mt-4 flex flex-wrap gap-3">
              <Link href={`/${locale}/b/new`} className="btn btn-primary">
                {t("create")}
              </Link>
              <Link href={`/${locale}/invite`} className="btn btn-secondary">
                {t("enterCode")}
              </Link>
            </p>
          </div>
        ) : (
          <div className="flex max-w-reading flex-col gap-4">
            <h1 className="text-heading font-semibold md:text-page">{t("listTitle")}</h1>
            <ul className="divide-y divide-line border-y border-line">
              {buildings.map((b) => (
                <li key={b.id}>
                  <Link
                    href={`/${locale}/b/${b.id}`}
                    className="flex min-h-14 flex-col justify-center px-2 hover:bg-hover"
                  >
                    <span className="font-medium">{typeset(locale, b.name)}</span>
                    <span className="text-caption text-ink-muted">
                      {[b.city, b.role === "board" ? nav("roleBoard") : nav("roleOwner")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="flex flex-wrap gap-3">
              <Link href={`/${locale}/b/new`} className="btn btn-secondary">
                {t("create")}
              </Link>
              <Link href={`/${locale}/invite`} className="btn btn-quiet">
                {t("enterCode")}
              </Link>
            </p>
          </div>
        )}
      </main>
    </SiteChrome>
  );
}

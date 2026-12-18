import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { CreateBuildingForm } from "@/features/buildings/components/create-building-form";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";
import { userOnPage } from "@/server/auth/pages";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/b/new">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Buildings" });
  return { title: t("newTitle") };
}

export default async function NewBuildingPage({ params }: PageProps<"/[locale]/b/new">) {
  const locale = await pageLocale(params);
  await userOnPage(locale, `/${locale}/b/new`);
  const t = await getTranslations({ locale, namespace: "Buildings" });

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} inApp />}>
      <main id="content" className={`${pageMainClass} py-10 md:py-16`}>
        <div className="flex flex-col gap-6">
          <div className="flex max-w-reading flex-col gap-2">
            <h1 className="text-heading font-semibold md:text-page">{t("newTitle")}</h1>
            <p className="text-ink-muted">{typeset(locale, t("newLede"))}</p>
          </div>
          <CreateBuildingForm
            locale={locale}
            labels={{
              name: t("name"),
              nameHint: t("nameHint"),
              street: t("street"),
              city: t("city"),
              postalCode: t("postalCode"),
              optional: t("optional"),
              submit: t("submit"),
            }}
          />
        </div>
      </main>
    </SiteChrome>
  );
}

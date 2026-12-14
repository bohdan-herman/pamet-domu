import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

type Props = PageProps<"/[locale]/b/[buildingId]/more">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("more")) };
}

/**
 * The phone tab bar's "Více" (C§19): review [board], deadlines, the
 * registers and settings. Wider screens have them in the sidebar or rail.
 */
export default async function MorePage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const viewer = await memberOnPage(locale, buildingId, `${base}/more`);
  const t = await getTranslations({ locale, namespace: "Nav" });
  const board = viewer.role === "board";
  const groups = [
    {
      title: null,
      items: [
        ...(board ? [{ href: `${base}/review`, label: t("review") }] : []),
        { href: `${base}/deadlines`, label: t("deadlines") },
      ],
    },
    {
      title: t("registers"),
      items: [
        { href: `${base}/registers/resolutions`, label: t("resolutions") },
        ...(board ? [{ href: `${base}/registers/contracts`, label: t("contracts") }] : []),
        { href: `${base}/registers/inspections`, label: t("inspections") },
      ],
    },
    { title: null, items: [{ href: `${base}/settings`, label: t("settings") }] },
  ];

  return (
    <div className="flex max-w-reading flex-col gap-6">
      <h1 className="text-heading font-semibold">{t("more")}</h1>
      {groups.map((group, index) => (
        <nav key={index} aria-label={group.title ?? t("more")} className="flex flex-col">
          {group.title ? (
            <h2 className="pb-1 text-caption font-medium text-ink-muted">{group.title}</h2>
          ) : null}
          <ul className="flex flex-col">
            {group.items.map((item) => (
              <li key={item.href} className="border-b border-line">
                <Link href={item.href} className="flex min-h-11 items-center justify-between py-2">
                  {item.label}
                  <ChevronRight aria-hidden className="size-4 text-ink-muted" strokeWidth={1.75} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
  );
}

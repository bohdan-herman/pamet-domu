import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { inspectionTimeline } from "@/features/registers/timeline";
import { pageLocale } from "@/i18n/locale";
import { formatDay, pragueToday } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { listInspections } from "@/server/dal/registers";

type Props = PageProps<"/[locale]/b/[buildingId]/registers/inspections">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Registers" });
  return {
    title: await buildingPageTitle(locale, (await params).buildingId, t("inspectionsTitle")),
  };
}

const DOT = {
  done: "size-2.5 rounded-full border-2 border-ink-muted",
  due: "size-2.5 rounded-full bg-accent",
  overdue: "size-2.5 rounded-full bg-danger",
} as const;

/**
 * The inspections calendar (04-screens § 9.3): per equipment, a 24-month
 * strip (12 past, 12 ahead) with done and due dots and the latest result;
 * on phones a list by month. Owners see inspections of documents they may
 * see (RLS).
 */
export default async function InspectionsPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const viewer = await memberOnPage(locale, buildingId, `${base}/registers/inspections`);
  const [rows, t, x] = await Promise.all([
    listInspections(viewer),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const today = pragueToday();
  const timeline = inspectionTimeline(rows, today);
  const monthName = (month: string, style: "short" | "long") =>
    new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
      month: style,
      year: style === "long" ? "numeric" : undefined,
      timeZone: "UTC",
    }).format(new Date(`${month}-15T00:00:00Z`));

  if (rows.length === 0) {
    return (
      <div className="flex max-w-wide flex-col gap-6">
        <h1 className="text-heading font-semibold md:text-page">{t("inspectionsTitle")}</h1>
        <div className="flex flex-col items-start gap-3">
          <p className="text-ink-muted">{typeset(locale, t("inspectionsEmpty"))}</p>
          {viewer.role === "board" ? (
            <Link href={`${base}/documents`} className="btn btn-primary">
              {t("uploadReport")}
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex max-w-wide flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("inspectionsTitle")}</h1>

      <section aria-label={t("timeline")} className="hidden flex-col gap-2 lg:flex">
        <div className="grid grid-cols-[10rem_repeat(24,minmax(0,1fr))_16rem] items-center gap-x-1 text-caption text-ink-muted">
          <span />
          {timeline.months.map((m) => (
            <span
              key={m}
              className={`text-center ${m === today.slice(0, 7) ? "font-semibold text-ink" : ""}`}
            >
              {m.endsWith("-01") ? m.slice(0, 4) : ""}
            </span>
          ))}
          <span />
        </div>
        {timeline.rows.map((row) => (
          <div
            key={row.equipment}
            className="grid grid-cols-[10rem_repeat(24,minmax(0,1fr))_16rem] items-center gap-x-1 border-b border-line py-2"
          >
            <span className="text-sm font-medium">{x(`equipment.${row.equipment}`)}</span>
            {timeline.months.map((m) => {
              const mark = row.marks[m];
              return (
                <span
                  key={m}
                  className="flex h-6 items-center justify-center"
                  title={monthName(m, "long")}
                >
                  {mark ? <span aria-hidden className={DOT[mark]} /> : null}
                </span>
              );
            })}
            <span className="flex flex-col text-caption">
              <span>
                {t("lastInspection")}: {formatDay(locale, row.latest.performedOn)} ·{" "}
                {x(`result.${row.latest.result}`)} ·{" "}
                {t("defects", { count: row.latest.defectsCount })}
              </span>
              <span className={row.overdue ? "font-semibold text-danger-ink" : "text-ink-muted"}>
                {t("nextDue")}:{" "}
                {row.latest.nextDueOn ? formatDay(locale, row.latest.nextDueOn) : t("notScheduled")}
                {row.overdue ? ` · ${t("overdue")}` : ""} ·{" "}
                <Link
                  className="text-accent-ink underline underline-offset-2"
                  href={`${base}/documents/${row.latest.documentId}${row.latest.sourcePage ? `?page=${row.latest.sourcePage}` : ""}`}
                >
                  {t("source")}
                </Link>
              </span>
            </span>
          </div>
        ))}
      </section>

      <section aria-label={t("byMonth")} className="flex flex-col gap-5 lg:hidden">
        {timeline.byMonth.map(({ month, events }) => (
          <div key={month} className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold first-letter:uppercase">
              {monthName(month, "long")}
            </h2>
            <ul className="flex flex-col gap-1 text-sm">
              {events.map((e) => (
                <li key={`${e.kind}-${e.inspectionId}`} className="flex items-center gap-2">
                  <span aria-hidden className={DOT[e.kind]} />
                  <span>{x(`equipment.${e.equipment}`)}</span>
                  <span className={e.kind === "overdue" ? "text-danger-ink" : "text-ink-muted"}>
                    {e.kind === "done"
                      ? t("doneOn", { date: formatDay(locale, e.day) })
                      : t("dueOn", { date: formatDay(locale, e.day) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

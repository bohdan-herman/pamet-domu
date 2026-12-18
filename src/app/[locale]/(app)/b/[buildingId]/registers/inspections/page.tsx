import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { SubmitOnChange } from "@/components/ui/submit-on-change";
import {
  INSPECTION_FILTERS,
  INSPECTION_SORTS,
  InspectionSearch,
} from "@/features/registers/schemas";
import { inspectionTimeline, type Mark } from "@/features/registers/timeline";
import { viewInspections } from "@/features/registers/views";
import { pageLocale } from "@/i18n/locale";
import { EQUIPMENT } from "@/lib/extraction";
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

/** C§25 dots; the accent is never decoration (design review M8, M-12). */
const DOT: Record<Mark, string> = {
  done: "size-2.5 rounded-full border-2 border-ink-muted",
  due: "size-2.5 rounded-full bg-ink",
  soon: "size-2.5 rounded-full bg-warning",
  overdue: "size-2.5 rounded-full bg-danger",
  pending: "size-2.5 rounded-full border-2 border-dashed border-ink-muted",
};

/**
 * The inspections calendar (04-screens § 9.3): per equipment, a 24-month
 * strip (12 past, 12 ahead) with month ticks, a today line, done and due
 * dots, and the latest result in two lines; on phones a list by month.
 * Filter by equipment and state, sort by name or next due date (US-08).
 * Owners see inspections of documents they may see (RLS).
 */
export default async function InspectionsPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const here = `${base}/registers/inspections`;
  const viewer = await memberOnPage(locale, buildingId, here);
  const search = InspectionSearch.parse(await searchParams);
  const [rows, t, x] = await Promise.all([
    listInspections(viewer),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const today = pragueToday();
  const thisMonth = today.slice(0, 7);
  const timeline = viewInspections(inspectionTimeline(rows, today), search);
  const filtered = Boolean(search.equipment ?? search.show);
  const intl = locale === "cs" ? "cs-CZ" : "en-GB";
  const monthName = (month: string, style: "short" | "long") =>
    new Intl.DateTimeFormat(intl, {
      month: style,
      year: style === "long" ? "numeric" : undefined,
      timeZone: "UTC",
    }).format(new Date(`${month}-15T00:00:00Z`));
  // Every third month is named (the current one falls on a tick); the year
  // rides on the first tick and on the first tick of each new year.
  const tickLabel = (index: number) => {
    const month = timeline.months[index];
    if (!month || index % 3 !== 0) return "";
    const previous = timeline.months[index - 3];
    const name = monthName(month, "short");
    return previous?.slice(0, 4) === month.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`;
  };
  const source = (r: { documentId: string; sourcePage: number | null }) =>
    `${base}/documents/${r.documentId}${r.sourcePage ? `?page=${r.sourcePage}` : ""}`;
  const review = (r: { documentId: string }) => `${base}/review/${r.documentId}`;
  const outcome = (r: { defectsCount: number; result: string }) =>
    r.defectsCount > 0 ? t("defects", { count: r.defectsCount }) : x(`result.${r.result}`);
  const linkClass = "text-accent-ink underline decoration-1 underline-offset-2";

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
    <div data-wide className="flex max-w-wide flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("inspectionsTitle")}</h1>
      <form method="get" role="search" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="field-label">{t("equipment")}</span>
          <select name="equipment" defaultValue={search.equipment ?? ""} className="input w-auto">
            <option value="">{t("allEquipment")}</option>
            {EQUIPMENT.map((e) => (
              <option key={e} value={e}>
                {x(`equipment.${e}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">{t("state")}</span>
          <select name="show" defaultValue={search.show ?? ""} className="input w-auto">
            <option value="">{t("stateAll")}</option>
            {INSPECTION_FILTERS.map((f) => (
              <option key={f} value={f}>
                {t(`inspectionShow_${f}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">{t("sort")}</span>
          <select name="sort" defaultValue={search.sort ?? "equipment"} className="input w-auto">
            {INSPECTION_SORTS.map((f) => (
              <option key={f} value={f}>
                {t(`inspectionSort_${f}`)}
              </option>
            ))}
          </select>
        </label>
        <noscript>
          <button type="submit" className="btn btn-secondary">
            {t("apply")}
          </button>
        </noscript>
        <SubmitOnChange />
        {filtered ? (
          <Link href={here} className="btn btn-quiet">
            {t("clearFilters")}
          </Link>
        ) : null}
      </form>

      {timeline.rows.length === 0 ? (
        <p className="text-ink-muted">{t("noResults")}</p>
      ) : (
        <>
          <section aria-label={t("timeline")} className="hidden flex-col lg:flex">
            <div className="grid grid-cols-[10rem_repeat(24,minmax(0,1fr))_20rem] items-end gap-x-1 pb-1 text-caption text-ink-muted">
              <span />
              {timeline.months.map((m, index) => (
                <span key={m} className="flex flex-col items-center gap-0.5">
                  <span
                    className={`whitespace-nowrap ${m === thisMonth ? "font-semibold text-ink" : ""}`}
                  >
                    {tickLabel(index)}
                  </span>
                  <span aria-hidden className="h-1.5 w-px bg-line-strong" />
                </span>
              ))}
              <span />
            </div>
            {timeline.rows.map((row) => (
              <div
                key={row.equipment}
                className="grid grid-cols-[10rem_repeat(24,minmax(0,1fr))_20rem] items-center gap-x-1 border-t border-line py-2"
              >
                <span className="text-sm font-medium">{x(`equipment.${row.equipment}`)}</span>
                {timeline.months.map((m) => {
                  const mark = row.marks[m];
                  return (
                    <span
                      key={m}
                      className="relative flex h-8 items-center justify-center"
                      title={monthName(m, "long")}
                    >
                      {m === thisMonth ? (
                        <span
                          aria-hidden
                          className="absolute inset-y-0 left-1/2 w-px bg-ink-muted"
                        />
                      ) : null}
                      {mark ? <span aria-hidden className={`relative ${DOT[mark]}`} /> : null}
                    </span>
                  );
                })}
                <span className="flex flex-col pl-3 text-caption">
                  {row.latest ? (
                    <>
                      <span>
                        {t("last")} {formatDay(locale, row.latest.performedOn)} ·{" "}
                        {outcome(row.latest)}
                      </span>
                      <span className="text-ink-muted">
                        {t("next")}{" "}
                        <span className={row.overdue ? "font-semibold text-danger-ink" : ""}>
                          {row.latest.nextDueOn
                            ? formatDay(locale, row.latest.nextDueOn)
                            : t("notScheduled")}
                          {row.overdue ? ` · ${t("overdue")}` : ""}
                        </span>{" "}
                        ·{" "}
                        <Link className={linkClass} href={source(row.latest)}>
                          {row.latest.sourcePage
                            ? t("page", { page: row.latest.sourcePage })
                            : t("source")}
                        </Link>
                      </span>
                    </>
                  ) : null}
                  {row.pending ? (
                    <Link className={linkClass} href={review(row.pending)}>
                      {t("inReview", {
                        date: formatDay(locale, row.pending.performedOn),
                        outcome: outcome(row.pending),
                      })}
                    </Link>
                  ) : null}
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
                <ul className="flex flex-col gap-2 text-sm">
                  {events.map((e) => {
                    const row = timeline.rows.find((r) => r.equipment === e.equipment);
                    const cited = e.kind === "pending" ? null : row?.latest;
                    return (
                      <li key={`${e.kind}-${e.inspectionId}`} className="flex items-start gap-2">
                        <span aria-hidden className={`mt-1.5 shrink-0 ${DOT[e.kind]}`} />
                        <span className="flex min-w-0 flex-col">
                          <span>
                            {x(`equipment.${e.equipment}`)}{" "}
                            <span
                              className={
                                e.kind === "overdue" ? "text-danger-ink" : "text-ink-muted"
                              }
                            >
                              {e.kind === "done"
                                ? t("doneOn", { date: formatDay(locale, e.day) })
                                : e.kind === "pending"
                                  ? t("inReviewShort", { date: formatDay(locale, e.day) })
                                  : t("dueOn", { date: formatDay(locale, e.day) })}
                            </span>
                          </span>
                          {e.kind === "pending" && row?.pending ? (
                            <Link
                              className="text-caption text-ink-muted underline-offset-2 hover:underline"
                              href={review(row.pending)}
                            >
                              {typeset(locale, row.pending.documentTitle)}
                            </Link>
                          ) : cited ? (
                            <Link
                              className="text-caption text-ink-muted underline-offset-2 hover:underline"
                              href={source(cited)}
                            >
                              {typeset(locale, cited.documentTitle)}
                              {cited.sourcePage
                                ? ` · ${t("page", { page: cited.sourcePage })}`
                                : ""}
                            </Link>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

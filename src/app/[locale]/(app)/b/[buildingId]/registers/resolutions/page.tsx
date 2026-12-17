import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { SubmitOnChange } from "@/components/ui/submit-on-change";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { SlashFocus } from "@/features/registers/components/slash-focus";
import { ResolutionSearch } from "@/features/registers/schemas";
import { pageLocale } from "@/i18n/locale";
import { RULE_TOPICS } from "@/lib/extraction";
import { formatDay, formatPercent } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { listResolutions, type ResolutionDto } from "@/server/dal/registers";

type Props = PageProps<"/[locale]/b/[buildingId]/registers/resolutions">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Registers" });
  return {
    title: await buildingPageTitle(locale, (await params).buildingId, t("resolutionsTitle")),
  };
}

/**
 * The resolutions log (04-screens § 9.1, US-08): grouped by meeting, newest
 * first, filtered by topic and year; replaced resolutions hidden unless
 * asked for. Owners see confirmed ones from documents they may see (RLS).
 */
export default async function ResolutionsPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const viewer = await memberOnPage(locale, buildingId, `${base}/registers/resolutions`);
  const search = ResolutionSearch.parse(await searchParams);
  const filtered = Boolean(search.topic ?? search.year ?? search.q);
  const [rows, t, x] = await Promise.all([
    listResolutions(viewer, {
      ...(search.topic ? { topic: search.topic } : {}),
      ...(search.year ? { year: search.year } : {}),
      ...(search.q ? { q: search.q } : {}),
      showSuperseded: search.superseded === "1",
    }),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const board = viewer.role === "board";
  const meetings = groupByMeeting(rows);
  const thisYear = new Date().getUTCFullYear();
  const years = Array.from({ length: 25 }, (_, i) => thisYear - i);

  return (
    <div className="flex max-w-wide flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("resolutionsTitle")}</h1>
      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
          <span className="field-label">{t("search")}</span>
          <span className="flex gap-2">
            <input
              id="resolutions-q"
              name="q"
              type="search"
              defaultValue={search.q ?? ""}
              maxLength={100}
              aria-keyshortcuts="/"
              placeholder={t("searchPlaceholder")}
              className="input"
            />
            <button type="submit" className="btn btn-secondary">
              {t("searchButton")}
            </button>
          </span>
        </label>
        <SlashFocus target="resolutions-q" />
        <label className="flex flex-col gap-1">
          <span className="field-label">{t("topic")}</span>
          <select name="topic" defaultValue={search.topic ?? ""} className="input">
            <option value="">{t("allTopics")}</option>
            {RULE_TOPICS.map((topic) => (
              <option key={topic} value={topic}>
                {x(`topic.${topic}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">{t("year")}</span>
          <select name="year" defaultValue={search.year ?? ""} className="input">
            <option value="">{t("allYears")}</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <label className="flex h-10 items-center gap-2 text-sm pointer-coarse:h-11">
          <input
            type="checkbox"
            name="superseded"
            value="1"
            defaultChecked={search.superseded === "1"}
          />
          {t("showSuperseded")}
        </label>
        <noscript>
          <button type="submit" className="btn btn-ghost">
            {t("apply")}
          </button>
        </noscript>
        <SubmitOnChange />
        {filtered ? (
          <Link href={`${base}/registers/resolutions`} className="btn btn-quiet">
            {t("clearFilters")}
          </Link>
        ) : null}
      </form>

      {rows.length === 0 ? (
        filtered ? (
          <p className="text-ink-muted">
            {typeset(locale, search.q ? t("noResultsQuery", { q: search.q }) : t("noResults"))}
          </p>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-ink-muted">
              {typeset(locale, board ? t("resolutionsEmptyBoard") : t("resolutionsEmptyOwner"))}
            </p>
            {board ? (
              <Link href={`${base}/documents`} className="btn btn-primary">
                {t("uploadMinutes")}
              </Link>
            ) : null}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-8">
          {meetings.map(({ date, present, items }) => (
            <section
              key={date ?? "none"}
              aria-label={date ? t("meeting", { date: formatDay(locale, date) }) : "–"}
            >
              <h2 className="border-b border-line pb-2 text-sm font-semibold">
                {date ? t("meeting", { date: formatDay(locale, date) }) : "–"}
                {items[0] ? (
                  <span className="font-normal text-ink-muted">
                    {" "}
                    · {typeset(locale, items[0].documentTitle)}
                  </span>
                ) : null}
                {present !== null ? (
                  <span className="font-normal text-ink-muted">
                    {" "}
                    · {t("present", { share: formatPercent(locale, present) })}
                  </span>
                ) : null}
              </h2>
              <ol className="flex flex-col">
                {items.map((r) => (
                  <li
                    key={r.id}
                    className={`flex flex-col gap-1 border-b border-line py-3 ${r.supersededBy ? "text-ink-muted" : ""}`}
                  >
                    <p className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-baseline gap-x-2">
                      <span className="text-sm whitespace-nowrap text-ink-muted tabular-nums">
                        {t("colNumber")}&nbsp;{r.number}
                      </span>
                      <span className="font-medium text-balance">{typeset(locale, r.title)}</span>
                    </p>
                    <blockquote className="quote line-clamp-2 pl-[3.25rem] text-sm">
                      „{r.text}“
                    </blockquote>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[3.25rem] text-caption text-ink-muted">
                      <span className={r.outcome === "rejected" ? "text-ink" : ""}>
                        {x(`outcome.${r.outcome}`)}
                      </span>
                      {r.votesFor !== null && r.totalVotes ? (
                        <span className="tabular-nums">
                          {t("votesFor", {
                            share: formatPercent(locale, r.votesFor / r.totalVotes),
                          })}
                        </span>
                      ) : null}
                      <span>{x(`topic.${r.topic}`)}</span>
                      {r.supersededBy ? (
                        <span className="badge badge-neutral">
                          {t("supersededBy", { number: r.supersededBy.number })}
                        </span>
                      ) : null}
                      {r.reviewStatus === "pending" ? (
                        <span className="badge badge-neutral">{t("pendingReview")}</span>
                      ) : null}
                      {r.sourcePage ? (
                        <Link
                          className="text-accent-ink underline decoration-1 underline-offset-2"
                          href={`${base}/documents/${r.documentId}?page=${r.sourcePage}${
                            r.charStart !== null && r.charEnd !== null
                              ? `&hl=${r.charStart}-${r.charEnd}`
                              : ""
                          }`}
                        >
                          {t("page", { page: r.sourcePage })}
                        </Link>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

interface Meeting {
  date: string | null;
  present: number | null;
  items: ResolutionDto[];
}

/** Rows arrive newest meeting first; one section per meeting date. */
function groupByMeeting(rows: ResolutionDto[]): Meeting[] {
  const meetings: Meeting[] = [];
  for (const row of rows) {
    const last = meetings.at(-1);
    if (last && last.date === row.meetingDate) last.items.push(row);
    else meetings.push({ date: row.meetingDate, present: row.presentShare, items: [row] });
  }
  return meetings;
}

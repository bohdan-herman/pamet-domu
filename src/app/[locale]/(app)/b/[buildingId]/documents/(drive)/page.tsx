import type { Metadata } from "next";
import Link from "next/link";
import { SubmitOnChange } from "@/components/ui/submit-on-change";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { DocumentList } from "@/features/documents/components/document-list";
import { UploadDocument } from "@/features/documents/components/upload-document";
import { driveFilters } from "@/features/documents/filters";
import { documentLabels } from "@/features/documents/labels";
import { driveRows } from "@/features/documents/rows";
import { DriveSearch } from "@/features/documents/schemas";
import { pageLocale } from "@/i18n/locale";
import { DOC_TYPES, VISIBILITIES } from "@/lib/documents";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { loadDrive } from "@/server/dal/documents";

type Props = PageProps<"/[locale]/b/[buildingId]/documents">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { t } = await documentLabels(locale);
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * The drive (04-screens § 6, US-04–06): the board manages uploads,
 * processing, audience and publication; owners browse what they may see —
 * RLS filters the rows, the page only chooses what to show.
 */
export default async function DocumentsPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const here = `/${locale}/b/${buildingId}/documents`;
  const viewer = await memberOnPage(locale, buildingId, here);
  const board = viewer.role === "board";
  const search = DriveSearch.parse(await searchParams);
  const filters = driveFilters(search, board);
  const filtered = Boolean(
    filters.q || filters.docType || filters.year || filters.visibility || filters.review,
  );

  const [drive, labels] = await Promise.all([loadDrive(viewer, filters), documentLabels(locale)]);
  const { t } = labels;
  const rows = await driveRows(locale, buildingId, board, drive.items);
  const firstRun = !filtered && drive.counts.total === 0;
  const upload = (trigger: string, variant: "primary" | "secondary" = "primary") =>
    board ? (
      <UploadDocument
        locale={locale}
        buildingId={buildingId}
        units={drive.units}
        labels={labels.upload(trigger)}
        variant={variant}
      />
    ) : null;

  const countParts = [t("countTotal", { count: drive.counts.total })];
  if (board && drive.counts.review)
    countParts.push(t("countReview", { count: drive.counts.review }));
  if (board && drive.counts.unpublished) {
    countParts.push(t("countUnpublished", { count: drive.counts.unpublished }));
  }
  if (board && drive.counts.failed)
    countParts.push(t("countFailed", { count: drive.counts.failed }));

  return (
    <div className="flex max-w-content flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
        {firstRun ? null : upload(t("upload"))}
      </div>

      {firstRun ? (
        board ? (
          <section className="flex max-w-[28rem] flex-col gap-4">
            <h2 className="text-title font-semibold">{t("emptyBoardTitle")}</h2>
            <p className="text-sm text-ink-muted">{typeset(locale, t("emptyBoardBody"))}</p>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
              <li>{t("emptyStep1")}</li>
              <li>{typeset(locale, t("emptyStep2"))}</li>
              <li>{t("emptyStep3")}</li>
            </ol>
            <div className="flex flex-col items-start gap-1">
              {upload(t("emptyUpload"))}
              <span className="text-caption text-ink-muted">{t("limits")}</span>
            </div>
          </section>
        ) : (
          <section className="flex max-w-[28rem] flex-col gap-2">
            <h2 className="text-title font-semibold">{t("emptyOwnerTitle")}</h2>
            <p className="text-sm text-ink-muted">{t("emptyOwner")}</p>
          </section>
        )
      ) : (
        <>
          <form method="get" role="search" className="flex flex-col gap-3">
            <div className="flex gap-2">
              <label htmlFor="drive-q" className="sr-only">
                {t("searchLabel")}
              </label>
              <input
                id="drive-q"
                name="q"
                type="search"
                defaultValue={search.q ?? ""}
                placeholder={t("searchPlaceholder")}
                className="input"
                maxLength={100}
              />
              <button type="submit" className="btn btn-secondary">
                {t("search")}
              </button>
            </div>
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="sr-only">{t("filters")}</legend>
              <FilterSelect
                name="type"
                label={t("filterType")}
                all={t("filterAll")}
                value={search.type}
              >
                {DOC_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`type_${type}`)}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect
                name="year"
                label={t("filterYear")}
                all={t("filterAll")}
                value={search.year}
              >
                {drive.years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </FilterSelect>
              {board ? (
                <FilterSelect
                  name="vis"
                  label={t("filterVisibility")}
                  all={t("filterAll")}
                  value={search.vis}
                >
                  {VISIBILITIES.map((visibility) => (
                    <option key={visibility} value={visibility}>
                      {visibility === "board"
                        ? t("visBoard")
                        : visibility === "owners"
                          ? t("visOwners")
                          : t("visUnit", { unit: "…" })}
                    </option>
                  ))}
                </FilterSelect>
              ) : null}
              {board ? (
                <label className="flex h-9 items-center gap-2 text-sm pointer-coarse:h-11">
                  <input
                    type="checkbox"
                    name="review"
                    value="1"
                    defaultChecked={search.review === "1"}
                    className="size-4.5 accent-accent"
                  />
                  {t("filterReview")}
                </label>
              ) : null}
              <noscript>
                <button type="submit" className="btn btn-secondary">
                  {t("applyFilters")}
                </button>
              </noscript>
              <SubmitOnChange />
              {filtered ? (
                <Link href={here} className="btn btn-quiet">
                  {t("clearFilters")}
                </Link>
              ) : null}
            </fieldset>
          </form>

          <div className="flex flex-col gap-0.5">
            <p className="text-sm text-ink-muted">{countParts.join(" · ")}</p>
            {viewer.demo ? (
              <p className="text-caption text-ink-muted">{t("demoFictional")}</p>
            ) : null}
          </div>

          {rows.length === 0 ? (
            <section className="flex max-w-[28rem] flex-col items-start gap-3">
              <p className="text-sm">
                {typeset(locale, search.q ? t("noResultsQuery", { q: search.q }) : t("noResults"))}
              </p>
              <Link href={here} className="btn btn-secondary">
                {t("clearFilters")}
              </Link>
            </section>
          ) : (
            <DocumentList
              key={JSON.stringify(search)}
              locale={locale}
              buildingId={buildingId}
              board={board}
              search={search}
              initialRows={rows}
              initialCursor={drive.nextCursor}
              labels={{
                loadMore: t("loadMore"),
                loadMoreFailed: t("loadMoreFailed"),
                endOfList: t("endOfList"),
                tracker: labels.tracker,
              }}
            />
          )}
        </>
      )}
      <Toaster />
    </div>
  );
}

function FilterSelect({
  name,
  label,
  all,
  value,
  children,
}: {
  name: string;
  label: string;
  all: string;
  value: string | number | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`drive-${name}`} className="text-caption text-ink-muted">
        {label}
      </label>
      <select id={`drive-${name}`} name={name} defaultValue={value ?? ""} className="input w-auto">
        <option value="">{all}</option>
        {children}
      </select>
    </div>
  );
}

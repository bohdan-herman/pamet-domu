import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { SubmitOnChange } from "@/components/ui/submit-on-change";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { CONTRACT_FILTERS, CONTRACT_SORTS, ContractSearch } from "@/features/registers/schemas";
import { NOTICE_WARN_DAYS, viewContracts } from "@/features/registers/views";
import { pageLocale } from "@/i18n/locale";
import { daysUntil, formatDay, formatMoney, pragueToday } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { listContracts, type ContractDto } from "@/server/dal/registers";

type Props = PageProps<"/[locale]/b/[buildingId]/registers/contracts">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Registers" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("contractsTitle")) };
}

/**
 * Contracts (04-screens § 9.2), board only: a table on desktop, a list on
 * phones, nearest notice date first; sortable and filterable (US-08). Owners
 * get not-found.
 */
export default async function ContractsPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const here = `${base}/registers/contracts`;
  const board = await boardOnPage(locale, buildingId, here);
  const search = ContractSearch.parse(await searchParams);
  const [all, t, x] = await Promise.all([
    listContracts(board),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const today = pragueToday();
  const rows = viewContracts(all, search, today);
  const price = (c: ContractDto) =>
    c.priceMinor === null
      ? "–"
      : x(`pricePer.${c.pricePeriod ?? "one_off"}`, {
          price: formatMoney(locale, c.priceMinor / 100),
        });
  const notice = (c: ContractDto) =>
    c.noticePeriod ? x(`period.${c.noticePeriod.unit}`, { n: c.noticePeriod.amount }) : "–";
  const day = (value: string | null) => (value ? formatDay(locale, value) : "–");
  const warn = (c: ContractDto) =>
    c.nextNoticeOn !== null && daysUntil(today, c.nextNoticeOn) <= NOTICE_WARN_DAYS
      ? "text-warning-ink font-semibold"
      : "";
  const source = (c: ContractDto) =>
    `${base}/documents/${c.documentId}${c.sourcePage ? `?page=${c.sourcePage}` : ""}`;

  return (
    <div data-wide className="flex max-w-wide flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("contractsTitle")}</h1>
      {all.length > 0 ? (
        <form method="get" role="search" className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="field-label">{t("state")}</span>
            <select name="show" defaultValue={search.show ?? ""} className="input w-auto">
              <option value="">{t("stateAll")}</option>
              {CONTRACT_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {t(`contractShow_${f}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">{t("sort")}</span>
            <select name="sort" defaultValue={search.sort ?? "notice"} className="input w-auto">
              {CONTRACT_SORTS.map((f) => (
                <option key={f} value={f}>
                  {t(`contractSort_${f}`)}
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
          {search.show ? (
            <Link href={here} className="btn btn-quiet">
              {t("clearFilters")}
            </Link>
          ) : null}
        </form>
      ) : null}
      {all.length === 0 ? (
        <p className="text-ink-muted">{typeset(locale, t("contractsEmpty"))}</p>
      ) : rows.length === 0 ? (
        <p className="text-ink-muted">{t("noResults")}</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto lg:block">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t("colSupplier")}</th>
                  <th scope="col">{t("colSubject")}</th>
                  <th scope="col" className="num">
                    {t("colPrice")}
                  </th>
                  <th scope="col">{t("colStart")}</th>
                  <th scope="col">{t("colEnd")}</th>
                  <th scope="col">{t("colNotice")}</th>
                  <th scope="col" className="num">
                    {t("colNextNotice")}
                  </th>
                  <th scope="col">{t("colRenewal")}</th>
                  <th scope="col">{t("source")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td className="min-w-44 font-medium">
                      {typeset(locale, c.counterpartyName)}
                      {c.reviewStatus === "pending" ? (
                        <span className="badge badge-neutral ml-2">{t("pendingReview")}</span>
                      ) : null}
                    </td>
                    <td className="max-w-64">
                      <span className="line-clamp-2">
                        {c.subject ? typeset(locale, c.subject) : "–"}
                      </span>
                    </td>
                    <td className="num tabular-nums">{price(c)}</td>
                    <td className="tabular-nums">{day(c.startDate)}</td>
                    <td className="tabular-nums">{c.endDate ? day(c.endDate) : t("indefinite")}</td>
                    <td>{notice(c)}</td>
                    <td className={`num tabular-nums ${warn(c)}`}>{day(c.nextNoticeOn)}</td>
                    <td>{c.autoRenewal === null ? "–" : c.autoRenewal ? x("yes") : x("no")}</td>
                    <td>
                      <Link
                        href={source(c)}
                        className="whitespace-nowrap text-accent-ink underline-offset-2 hover:underline"
                      >
                        {c.sourcePage ? t("page", { page: c.sourcePage }) : t("source")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="flex flex-col lg:hidden">
            {rows.map((c) => (
              <li key={c.id} className="border-b border-line">
                <Link href={source(c)} className="flex flex-col gap-0.5 py-3">
                  <span className="font-medium">
                    {typeset(locale, c.counterpartyName)}
                    {c.subject ? (
                      <span className="font-normal"> – {typeset(locale, c.subject)}</span>
                    ) : null}
                  </span>
                  <span className="text-caption text-ink-muted">
                    {c.sourcePage ? `${t("page", { page: c.sourcePage })} · ` : ""}
                    {price(c)}
                    {c.nextNoticeOn ? (
                      <span className={warn(c)}>
                        {" "}
                        · {t("noticeBy", { date: day(c.nextNoticeOn) })}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

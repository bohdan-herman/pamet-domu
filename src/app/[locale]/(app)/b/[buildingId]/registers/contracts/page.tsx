import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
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

/** A notice date this close is a warning (04-screens § 9.2). */
const WARN_DAYS = 60;

/**
 * Contracts (04-screens § 9.2), board only: a table on desktop, a list on
 * phones, nearest notice date first. Owners get not-found.
 */
export default async function ContractsPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const board = await boardOnPage(locale, buildingId, `${base}/registers/contracts`);
  const [rows, t, x] = await Promise.all([
    listContracts(board),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const today = pragueToday();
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
    c.nextNoticeOn !== null && daysUntil(today, c.nextNoticeOn) <= WARN_DAYS
      ? "text-warning-ink font-semibold"
      : "";
  const source = (c: ContractDto) =>
    `${base}/documents/${c.documentId}${c.sourcePage ? `?page=${c.sourcePage}` : ""}`;

  return (
    <div className="flex max-w-wide flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("contractsTitle")}</h1>
      {rows.length === 0 ? (
        <p className="text-ink-muted">{typeset(locale, t("contractsEmpty"))}</p>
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
                    <td className="font-medium">
                      {typeset(locale, c.counterpartyName)}
                      {c.reviewStatus === "pending" ? (
                        <span className="badge badge-neutral ml-2">{t("pendingReview")}</span>
                      ) : null}
                    </td>
                    <td className="max-w-64 truncate">
                      {c.subject ? typeset(locale, c.subject) : "–"}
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
                        className="text-accent-ink underline underline-offset-2"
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

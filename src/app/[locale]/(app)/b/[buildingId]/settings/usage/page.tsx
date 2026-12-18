import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { pageLocale } from "@/i18n/locale";
import { questionsLeft } from "@/lib/ask";
import { formatDate } from "@/lib/format";
import { CHAT_SETTINGS } from "@/server/ai/models";
import { isBoard } from "@/server/auth/guards";
import { memberOnPage } from "@/server/auth/pages";
import { getAllowance, getBuildingUsage, listMyDailyUse } from "@/server/dal/usage";
import { chatLimits, getEnv } from "@/server/platform/env";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/usage">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Usage" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

const PURPOSES = ["chat", "draft_reply", "classify", "transcribe", "extract", "recheck"];

/**
 * Usage (04-screens § 16, US-12): everyone sees their own daily allowance
 * and last 30 days; the board also sees the building's month, by purpose
 * and by member, without any question text. (Editing the building's limit
 * is not built yet: it lives in the app configuration.)
 */
export default async function UsagePage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/usage`,
  );
  const env = getEnv();
  const limits = chatLimits(env, viewer.role);
  const [t, allowance, days, building] = await Promise.all([
    getTranslations({ locale, namespace: "Usage" }),
    getAllowance(viewer, limits.userDayMicroUsd),
    listMyDailyUse(viewer),
    isBoard(viewer) ? getBuildingUsage(viewer, limits.buildingMonthMicroUsd) : null,
  ]);
  const usd = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (micro: number) => usd.format(micro / 1_000_000);
  const left = questionsLeft(
    allowance.limitMicroUsd,
    allowance.usedMicroUsd,
    CHAT_SETTINGS.estimateMicroUsd,
  );
  const maxQuestions = Math.max(1, ...days.map((d) => d.questions));
  const purposeLabel = (purpose: string) =>
    t(PURPOSES.includes(purpose) ? `purpose_${purpose}` : "purpose_other");

  return (
    <div className="flex max-w-content flex-col gap-10">
      <section className="flex flex-col gap-3">
        <h2 className="text-title font-semibold">{t("yours")}</h2>
        <Meter value={left.left} total={left.total} />
        <p className="text-sm">{t("today", left)}</p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-title font-semibold">{t("last30")}</h2>
        {days.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("none")}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-caption text-ink-muted">
              <tr>
                <th className="py-2 font-medium">{t("day")}</th>
                <th className="py-2 font-medium">{t("questions")}</th>
                <th className="py-2 text-right font-medium">{t("cost")}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.day} className="border-t border-line">
                  <td className="py-2 whitespace-nowrap">
                    {formatDate(locale, new Date(`${day.day}T12:00:00Z`))}
                  </td>
                  <td className="w-full py-2">
                    <span className="flex items-center gap-2">
                      {/* SVG attributes, not a style attribute: the CSP blocks those (M8 N-7). */}
                      <svg
                        aria-hidden
                        className="h-1.5 w-full max-w-48 text-ink-muted"
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                      >
                        <rect
                          width={(day.questions / maxQuestions) * 100}
                          height="6"
                          rx="3"
                          fill="currentColor"
                        />
                      </svg>
                      <span className="tabular-nums">{day.questions}</span>
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{money(day.costMicroUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {building ? (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t("building")}</h2>
            <SpendMeter spent={building.month.usedMicroUsd} limit={building.month.limitMicroUsd} />
            <p className="text-sm">
              {t("monthOf", {
                used: money(building.month.usedMicroUsd),
                limit: money(building.month.limitMicroUsd),
              })}
            </p>
            <p className="text-caption text-ink-muted">{t("limitNote")}</p>
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t("byPurpose")}</h2>
            {building.byPurpose.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("empty")}</p>
            ) : (
              <UsageTable
                head={[t("purpose"), t("calls"), t("cost")]}
                rows={building.byPurpose.map((p) => [
                  purposeLabel(p.purpose),
                  p.calls,
                  money(p.costMicroUsd),
                ])}
              />
            )}
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t("byMember")}</h2>
            <p className="text-caption text-ink-muted">{t("privacy")}</p>
            {building.byMember.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("empty")}</p>
            ) : (
              <UsageTable
                head={[t("member"), t("questions"), t("cost")]}
                rows={building.byMember.map((m) => [m.name, m.questions, money(m.costMicroUsd)])}
              />
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

/** A segmented meter (C§22.1): up to 10 segments, warning colour when low. */
function Meter({ value, total }: { value: number; total: number }) {
  const segments = Math.min(Math.max(total, 1), 10);
  const filled = total > 0 ? Math.ceil((Math.max(0, value) / total) * segments) : 0;
  const low = filled <= Math.ceil(segments / 3);
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: segments }, (_, i) => (
        <span
          key={i}
          className={`h-2 w-6 rounded-full ${i < filled ? (low ? "bg-warning" : "bg-ink-muted") : "bg-line"}`}
        />
      ))}
    </span>
  );
}

/**
 * A spend meter (design review M8, m-6): fills with what was spent, so it
 * is empty at 0; ten `subtle` segments, filled `ink-muted`, `warning` from
 * 80 % of the limit.
 */
function SpendMeter({ spent, limit }: { spent: number; limit: number }) {
  const segments = 10;
  const share = limit > 0 ? Math.min(1, Math.max(0, spent) / limit) : 0;
  const filled = Math.ceil(share * segments);
  const high = share >= 0.8;
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: segments }, (_, i) => (
        <span
          key={i}
          className={`h-2 w-6 rounded-full ${i < filled ? (high ? "bg-warning" : "bg-ink-muted") : "bg-subtle"}`}
        />
      ))}
    </span>
  );
}

function UsageTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-caption text-ink-muted">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={`py-2 font-medium ${i > 0 ? "text-right" : ""}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-t border-line">
            {row.map((cell, i) => (
              <td key={i} className={`py-2 ${i > 0 ? "text-right tabular-nums" : ""}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

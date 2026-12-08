import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CreateInvite } from "@/features/members/components/create-invite";
import { RevokeInvite } from "@/features/members/components/revoke-invite";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { listInvites, type InviteState } from "@/server/dal/invites";
import { listUnits } from "@/server/dal/units";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/invites">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Invites" });
  return { title: t("title") };
}

/** Invites (04-screens § 14, US-02): board only. */
export default async function InvitesPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await boardOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/invites`,
  );
  const [invites, units] = await Promise.all([listInvites(viewer), listUnits(viewer)]);
  const t = await getTranslations({ locale, namespace: "Invites" });
  const STATE: Record<InviteState, string> = {
    valid: t("stateValid"),
    expired: t("stateExpired"),
    used: t("stateUsed"),
    revoked: t("stateRevoked"),
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
        <CreateInvite
          locale={locale}
          buildingId={buildingId}
          units={units.map((u) => ({ id: u.id, label: u.label }))}
          labels={{
            create: t("create"),
            createTitle: t("createTitle"),
            unit: t("unit"),
            unitNone: t("unitNone"),
            role: t("role"),
            roleOwner: t("roleOwner"),
            roleBoard: t("roleBoard"),
            days: t("days"),
            daysHint: t("daysHint"),
            uses: t("uses"),
            usesHint: t("usesHint"),
            submit: t("submit"),
            close: t("close"),
            code: t("code"),
            link: t("link"),
            copy: t("copy"),
            copied: t("copied"),
            print: t("print"),
            codeOnce: typeset(locale, t("codeOnce")),
            qrAlt: t("qrAlt"),
            printFor: t.raw("printFor") as string,
            printUnit: t.raw("printUnit") as string,
            printValid: t.raw("printValid") as string,
            printSteps: [t("printStep1"), t("printStep2"), t("printStep3")],
          }}
        />
      </div>

      {invites.length === 0 ? (
        <div className="flex max-w-reading flex-col gap-1">
          <p className="text-title font-semibold">{t("emptyTitle")}</p>
          <p className="text-ink-muted">{typeset(locale, t("emptyBody"))}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t("listUnit")}</th>
                <th scope="col" className="hidden md:table-cell">
                  {t("listRole")}
                </th>
                <th scope="col" className="num">
                  {t("listExpires")}
                </th>
                <th scope="col" className="num hidden md:table-cell">
                  {t("listUses")}
                </th>
                <th scope="col" className="hidden md:table-cell">
                  {t("listState")}
                </th>
                <th scope="col">
                  <span className="sr-only">{t("revoke")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invites.map((invite) => (
                <tr
                  key={invite.id}
                  className={invite.state === "valid" ? undefined : "text-ink-muted"}
                >
                  <td>{invite.unitLabel ?? t("unitNone")}</td>
                  <td className="hidden md:table-cell">
                    {invite.role === "board" ? t("roleBoard") : t("roleOwner")}
                  </td>
                  <td className="num">
                    <time dateTime={invite.expiresAt.toISOString()}>
                      {formatDate(locale, invite.expiresAt)}
                    </time>
                  </td>
                  <td className="num hidden md:table-cell">
                    {invite.usedCount}/{invite.maxUses}
                  </td>
                  <td className="hidden md:table-cell">{STATE[invite.state]}</td>
                  <td className="num py-1">
                    {invite.state === "valid" ? (
                      <RevokeInvite
                        locale={locale}
                        buildingId={buildingId}
                        inviteId={invite.id}
                        label={t("revoke")}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

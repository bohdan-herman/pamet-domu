import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { CreateInvite } from "@/features/members/components/create-invite";
import { RevokeInvite } from "@/features/members/components/revoke-invite";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { listInvites, type InviteRow } from "@/server/dal/invites";
import { listUnits } from "@/server/dal/units";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/invites">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Invites" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * Invites (04-screens § 14, US-02): board only. A table from 768 px; on
 * phones a list whose rows say role, expiry, uses and state in words
 * (design review M1, M-5: state never by colour alone, no sideways scroll).
 */
export default async function InvitesPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await boardOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/invites`,
  );
  const [invites, units, t] = await Promise.all([
    listInvites(viewer),
    listUnits(viewer),
    getTranslations({ locale, namespace: "Invites" }),
  ]);

  const role = (invite: InviteRow) => (invite.role === "board" ? t("roleBoard") : t("roleOwner"));
  const title = (invite: InviteRow) =>
    invite.unitLabel ? t("listUnitTitle", { unit: invite.unitLabel }) : t("unitNone");
  const state = (invite: InviteRow) =>
    invite.state === "expired"
      ? t("stateExpiredOn", { date: formatDate(locale, invite.expiresAt) })
      : {
          valid: t("stateValid"),
          used: t("stateUsed"),
          revoked: t("stateRevoked"),
        }[invite.state];
  const revoke = (invite: InviteRow, variant: "button" | "menu") =>
    invite.state === "valid" ? (
      <RevokeInvite
        locale={locale}
        buildingId={buildingId}
        inviteId={invite.id}
        variant={variant}
        labels={{
          revoke: t("revoke"),
          actions: t("actions", { label: title(invite) }),
          title: invite.unitLabel
            ? t("revokeTitle", { unit: invite.unitLabel })
            : t("revokeTitleNoUnit"),
          body: t("revokeBody"),
          confirm: t("revokeConfirm"),
          keep: t("keep"),
          revoked: t("revoked"),
        }}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="sr-only">{t("title")}</h2>
        <CreateInvite
          locale={locale}
          buildingId={buildingId}
          units={units.map((u) => ({ id: u.id, label: u.label }))}
          labels={{
            create: t("create"),
            createTitle: t("createTitle"),
            unit: t("unit"),
            unitNone: t("unitNone"),
            unitChoose: t("unitChoose"),
            role: t("role"),
            roleOwner: t("roleOwner"),
            roleBoard: t("roleBoard"),
            days: t("days"),
            daysHint: t("daysHint"),
            uses: t("uses"),
            usesHint: t("usesHint"),
            submit: t("submit"),
            close: t("close"),
            cancel: t("cancel"),
            done: t("done"),
            another: t("another"),
            code: t("code"),
            link: t("link"),
            copy: t("copy"),
            copied: t("copied"),
            share: t("share"),
            print: t("print"),
            codeOnce: typeset(locale, t("codeOnce")),
            qrAlt: t("qrAlt"),
            printEyebrow: t("printEyebrow"),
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
        <>
          <ul className="divide-y divide-line border-y border-line md:hidden">
            {invites.map((invite) => (
              <li
                key={invite.id}
                className={`flex min-h-14 items-center gap-3 py-2 ${
                  invite.state === "valid" ? "" : "text-ink-muted"
                }`}
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="text-sm font-medium">{title(invite)}</p>
                  <p className="text-caption text-ink-muted">
                    {[
                      role(invite),
                      t("metaValid", { date: formatDate(locale, invite.expiresAt) }),
                      t("metaUses", { used: invite.usedCount, max: invite.maxUses }),
                    ].join(" · ")}
                  </p>
                  <p className="text-caption">{state(invite)}</p>
                </div>
                {revoke(invite, "menu")}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t("listUnit")}</th>
                  <th scope="col">{t("listRole")}</th>
                  <th scope="col" className="num">
                    {t("listExpires")}
                  </th>
                  <th scope="col" className="num">
                    {t("listUses")}
                  </th>
                  <th scope="col">{t("listState")}</th>
                  <th scope="col">
                    <span className="sr-only">{t("revokeConfirm")}</span>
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
                    <td>{role(invite)}</td>
                    <td className="num">
                      <time dateTime={invite.expiresAt.toISOString()}>
                        {formatDate(locale, invite.expiresAt)}
                      </time>
                    </td>
                    <td className="num">
                      {invite.usedCount}/{invite.maxUses}
                    </td>
                    <td>{state(invite)}</td>
                    <td className="num py-1">{revoke(invite, "button")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Toaster />
    </div>
  );
}

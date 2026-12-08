import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MemberActions } from "@/features/members/components/member-actions";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { boardOnPage } from "@/server/auth/pages";
import { listMembers } from "@/server/dal/members";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/members">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Members" });
  return { title: t("title") };
}

/** Members (04-screens § 14, US-03): board only; owners get the not-found page. */
export default async function MembersPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await boardOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/members`,
  );
  const members = await listMembers(viewer);
  const t = await getTranslations({ locale, namespace: "Members" });
  const roleLabel = (role: "board" | "owner") =>
    role === "board" ? t("roleBoard") : t("roleOwner");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
        <p className="text-sm text-ink-muted">{t("inviteMore")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t("name")}</th>
              <th scope="col" className="hidden md:table-cell">
                {t("units")}
              </th>
              <th scope="col" className="hidden md:table-cell">
                {t("role")}
              </th>
              <th scope="col" className="hidden md:table-cell">
                {t("status")}
              </th>
              <th scope="col" className="num hidden lg:table-cell">
                {t("since")}
              </th>
              <th scope="col">
                <span className="sr-only">{t("actions", { name: "" })}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.membershipId}>
                <td className="py-2">
                  <span className="font-medium">
                    {m.name}{" "}
                    {m.isSelf ? (
                      <span className="font-normal text-ink-muted">{t("you")}</span>
                    ) : null}
                  </span>
                  <span className="block text-caption text-ink-muted">{m.email}</span>
                  <span className="block text-caption text-ink-muted md:hidden">
                    {[
                      roleLabel(m.role),
                      m.units.join(", "),
                      m.status === "revoked" ? t("revoked") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </td>
                <td className="hidden md:table-cell">{m.units.join(", ")}</td>
                <td className="hidden md:table-cell">{roleLabel(m.role)}</td>
                <td className="hidden md:table-cell">
                  <span className={m.status === "active" ? undefined : "text-ink-muted"}>
                    {m.status === "active" ? t("active") : t("revoked")}
                  </span>
                </td>
                <td className="num hidden lg:table-cell">
                  <time dateTime={m.since.toISOString()}>{formatDate(locale, m.since)}</time>
                </td>
                <td className="num w-14">
                  {m.status === "active" ? (
                    <MemberActions
                      locale={locale}
                      buildingId={buildingId}
                      membershipId={m.membershipId}
                      role={m.role}
                      canLeaveBoard={m.canLeaveBoard}
                      labels={{
                        actions: t("actions", { name: m.name }),
                        makeBoard: t("makeBoard"),
                        makeOwner: t("makeOwner"),
                        revoke: t("revoke"),
                        revokeTitle: t("revokeTitle"),
                        revokeBody: t("revokeBody", { name: m.name }),
                        revokeConfirm: t("revokeConfirm"),
                        cancel: t("cancel"),
                        lastBoard: t("lastBoard"),
                      }}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

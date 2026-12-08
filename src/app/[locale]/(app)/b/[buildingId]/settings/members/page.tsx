import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { MemberActions } from "@/features/members/components/member-actions";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { listMembers } from "@/server/dal/members";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/members">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Members" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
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
  const unitsLabel = (units: string[]) =>
    units.length > 0 ? t("unitsMeta", { count: units.length, units: units.join(", ") }) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="sr-only">{t("title")}</h2>
        <p className="text-sm text-ink-muted">{t("inviteMore")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead className="max-md:sr-only">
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
            {members.map((m) => {
              const active = m.status === "active";
              const name = typeset(locale, m.name);
              return (
                <tr key={m.membershipId} className={active ? undefined : "text-ink-muted"}>
                  <td className="py-2">
                    <span className="font-medium">
                      {name}{" "}
                      {m.isSelf ? (
                        <span className="font-normal text-ink-muted">{t("you")}</span>
                      ) : null}
                    </span>
                    <span className="block text-caption text-ink-muted">{m.email}</span>
                    <span className="block text-caption text-ink-muted md:hidden">
                      {[roleLabel(m.role), unitsLabel(m.units), active ? null : t("revoked")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </td>
                  <td className="hidden md:table-cell">{m.units.join(", ")}</td>
                  <td className="hidden md:table-cell">{roleLabel(m.role)}</td>
                  <td className="hidden md:table-cell">{active ? t("active") : t("revoked")}</td>
                  <td className="num hidden lg:table-cell">
                    <time dateTime={m.since.toISOString()}>{formatDate(locale, m.since)}</time>
                  </td>
                  <td className="num w-14">
                    {active ? (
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
                          revoke: m.isSelf ? t("leave") : t("revoke"),
                          revokeTitle: m.isSelf ? t("leaveTitle") : t("revokeTitle"),
                          revokeBody: m.isSelf ? t("leaveBody") : t("revokeBody", { name: m.name }),
                          revokeConfirm: m.isSelf ? t("leaveConfirm") : t("revokeConfirm"),
                          cancel: t("cancel"),
                          lastBoard: t("lastBoard"),
                          nowBoard: t("nowBoard", { name: m.name }),
                          nowOwner: t("nowOwner", { name: m.name }),
                          removed: t("removedName", { name: m.name }),
                        }}
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Toaster />
    </div>
  );
}

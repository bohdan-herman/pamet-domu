import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import Link from "next/link";
import { InviteCodeForm } from "@/features/members/components/invite-code-form";
import { JoinBuilding } from "@/features/members/components/join-building";
import { forgetInviteCodeAction } from "@/features/members/actions";
import { heldInviteCode } from "@/features/members/invite-cookie";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { getSessionUser } from "@/server/auth/session";
import { previewInvite } from "@/server/dal/invites";
import { getEnv } from "@/server/platform/env";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/invite">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Invite" });
  return { title: t("pageTitle") };
}

/**
 * Invite redeem (04-screens § 2): enter or scan a code → see the building,
 * unit and expiry → sign up or sign in → join with one click. The code lives
 * in an HttpOnly cookie meanwhile; every lookup is rate-limited per IP.
 */
export default async function InvitePage({ params }: PageProps<"/[locale]/invite">) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Invite" });
  const errors = await getTranslations({ locale, namespace: "Errors" });
  const code = await heldInviteCode();

  if (!code) {
    return (
      <>
        <h1 className="text-heading font-semibold md:text-page">{t("enterTitle")}</h1>
        <InviteCodeForm
          locale={locale}
          labels={{ code: t("code"), codeHint: t("codeHint"), submit: t("continue") }}
        />
      </>
    );
  }

  const allowed = await withinLimit(getEnv().RL_AUTH, `auth:${clientIp(await headers())}`);
  const [preview, user] = await Promise.all([
    allowed ? previewInvite(code) : null,
    getSessionUser(),
  ]);
  const anotherCode = (
    <form action={forgetInviteCodeAction}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className="btn btn-quiet">
        {t("otherCode")}
      </button>
    </form>
  );

  const problem = !allowed
    ? errors("rateLimited")
    : !preview
      ? t("wrong")
      : preview.state === "expired"
        ? t("expired", { date: formatDate(locale, preview.expiresAt) })
        : preview.state === "used"
          ? t("used")
          : preview.state === "revoked"
            ? t("revoked")
            : null;

  if (problem || !preview) {
    return (
      <>
        <h1 className="text-heading font-semibold md:text-page">{t("pageTitle")}</h1>
        <p role="alert" className="text-danger-ink">
          {typeset(locale, problem ?? t("wrong"))}
        </p>
        {anotherCode}
      </>
    );
  }

  const details = [
    preview.unitLabel ? t("previewUnit", { unit: preview.unitLabel }) : null,
    preview.role === "board" ? t("asBoard") : t("asOwner"),
    t("previewValid", { date: formatDate(locale, preview.expiresAt) }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-heading font-semibold text-balance md:text-page">
          {t("previewTitle", { building: preview.buildingName })}
        </h1>
        <p className="text-ink-muted">{details}</p>
      </div>
      {user ? (
        <JoinBuilding locale={locale} label={t("join")} />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-ink-muted">{typeset(locale, t("signedOutHint"))}</p>
          <Link
            href={`/${locale}/sign-up?next=/${locale}/invite`}
            className="btn btn-primary btn-full"
          >
            {t("signUp")}
          </Link>
          <Link
            href={`/${locale}/sign-in?next=/${locale}/invite`}
            className="btn btn-secondary btn-full"
          >
            {t("signIn")}
          </Link>
        </div>
      )}
      {anotherCode}
    </>
  );
}

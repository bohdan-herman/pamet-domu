import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import Link from "next/link";
import { linkClass } from "@/components/site-chrome";
import { Alert } from "@/components/ui/form-alert";
import { signOut } from "@/features/auth/actions";
import { forgetInviteCodeAction } from "@/features/members/actions";
import { InviteCodeForm } from "@/features/members/components/invite-code-form";
import { JoinBuilding } from "@/features/members/components/join-building";
import { heldInviteCode } from "@/features/members/invite-cookie";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { getSessionUser } from "@/server/auth/session";
import { previewInvite } from "@/server/dal/invites";
import { getEnv } from "@/server/platform/env";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";
import { cspNonce } from "@/server/platform/security-headers";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/invite">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Invite" });
  return { title: t("pageTitle") };
}

/** Before paint: a QR link (#CODE) shows "Načítáme pozvánku…", not the empty form. */
const READING_SCRIPT = "if(location.hash.length>1)document.documentElement.dataset.inviteLink=''";

/**
 * Invite redeem (04-screens § 2): enter or scan a code → see the building,
 * unit and expiry → sign up or sign in → join with one click. The code lives
 * in an HttpOnly cookie meanwhile; every lookup is rate-limited per IP. The
 * building's own name is the heading: Czech cannot decline it after "do
 * domu" (design review M1, M-2).
 */
export default async function InvitePage({ params }: PageProps<"/[locale]/invite">) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Invite" });
  const code = await heldInviteCode();
  const requestHeaders = await headers();
  const codeForm = (initial?: { code: string; error: string }) => (
    <InviteCodeForm
      key={initial ? "retry" : "new"}
      locale={locale}
      initial={initial}
      labels={{
        code: t("code"),
        codeHint: t("codeHint"),
        submit: t("continue"),
        loading: t("loading"),
      }}
    />
  );

  if (!code) {
    return (
      <>
        <script
          nonce={cspNonce(requestHeaders.get("content-security-policy"))}
          dangerouslySetInnerHTML={{ __html: READING_SCRIPT }}
        />
        <h1 className="text-heading font-semibold md:text-page">{t("enterTitle")}</h1>
        {codeForm()}
      </>
    );
  }

  const allowed = await withinLimit(getEnv().RL_AUTH, `auth:${clientIp(requestHeaders)}`);
  const [preview, user] = await Promise.all([
    allowed ? previewInvite(code) : null,
    getSessionUser(),
  ]);

  if (allowed && !preview) {
    // A code that matches nothing is a field error; the field keeps it.
    return (
      <>
        <h1 className="text-heading font-semibold md:text-page">{t("enterTitle")}</h1>
        {codeForm({ code, error: t("wrong") })}
      </>
    );
  }

  const anotherCode = (
    <form action={forgetInviteCodeAction}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className="btn btn-secondary">
        {t("otherCode")}
      </button>
    </form>
  );

  const problem = !preview
    ? (await getTranslations({ locale, namespace: "Errors" }))("rateLimited")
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
        <Alert tone="danger">{typeset(locale, problem ?? t("wrong"))}</Alert>
        <div>{anotherCode}</div>
      </>
    );
  }

  const meta = [
    preview.role === "board"
      ? t("metaBoard")
      : preview.unitLabel
        ? t("metaOwnerUnit", { unit: preview.unitLabel })
        : t("metaOwner"),
    t("previewValid", { date: formatDate(locale, preview.expiresAt) }),
  ].join(" · ");

  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="text-caption text-ink-muted">{t("eyebrow")}</p>
        <h1 className="text-heading font-semibold text-balance md:text-page">
          {typeset(locale, preview.buildingName)}
        </h1>
        <p className="text-ink-muted">{meta}</p>
      </div>
      {user ? (
        <div className="flex flex-col gap-3">
          <form action={signOut} className="text-sm text-ink-muted">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="next" value={`/${locale}/invite`} />
            {typeset(locale, t("joinAs", { name: user.name, email: user.email }))} {t("notYou")}{" "}
            <button
              type="submit"
              className="text-accent-ink underline decoration-1 underline-offset-2"
            >
              {t("signOut")}
            </button>
          </form>
          <JoinBuilding locale={locale} label={t("join")} />
        </div>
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
      <form action={forgetInviteCodeAction}>
        <input type="hidden" name="locale" value={locale} />
        <button type="submit" className={`${linkClass} text-sm`}>
          {t("otherCode")}
        </button>
      </form>
    </>
  );
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { linkClass } from "@/components/site-chrome";
import { SignInForm } from "@/features/auth/components/auth-forms";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";
import { PASSWORD_MIN_LENGTH } from "@/server/auth/better-auth";
import { getSessionUser } from "@/server/auth/session";
import { SafeNext } from "@/features/shared/action";
import { getEnv, turnstileConfig } from "@/server/platform/env";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/sign-in">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Auth" });
  return { title: t("signInTitle") };
}

export default async function SignInPage({ params, searchParams }: PageProps<"/[locale]/sign-in">) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const next = SafeNext.parse(query.next);
  if (await getSessionUser()) redirect(next ?? `/${locale}/b`);
  const t = await getTranslations({ locale, namespace: "Auth" });
  const turnstile = turnstileConfig(getEnv());

  return (
    <>
      <h1 className="text-heading font-semibold md:text-page">{t("signInTitle")}</h1>
      {query.signedOut === "1" ? (
        <p role="status" className="text-ink-muted">
          {t("signedOut")}
        </p>
      ) : null}
      {next === `/${locale}/invite` ? <p className="text-ink-muted">{t("invitePending")}</p> : null}
      <SignInForm
        locale={locale}
        next={next}
        turnstileSiteKey={turnstile.mode === "enforce" ? turnstile.siteKey : undefined}
        passwordMinLength={PASSWORD_MIN_LENGTH}
        labels={{
          name: t("name"),
          nameHint: t("nameHint"),
          email: t("email"),
          password: t("password"),
          passwordHint: t("passwordHint"),
          showPassword: t("showPassword"),
          hidePassword: t("hidePassword"),
          submit: t("submitSignIn"),
          turnstile: t("turnstile"),
        }}
      />
      <ul className="flex flex-col text-sm">
        <li>
          <Link
            className={linkClass}
            href={
              next ? `/${locale}/sign-up?next=${encodeURIComponent(next)}` : `/${locale}/sign-up`
            }
          >
            {t("toSignUp")}
          </Link>
        </li>
        <li>
          <Link className={linkClass} href={`/${locale}/invite`}>
            {t("haveInvite")}
          </Link>
        </li>
      </ul>
      <p className="text-sm text-ink-muted">{typeset(locale, t("forgot"))}</p>
    </>
  );
}

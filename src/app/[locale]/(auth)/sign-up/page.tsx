import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { linkClass } from "@/components/site-chrome";
import { SignUpForm } from "@/features/auth/components/auth-forms";
import { SafeNext } from "@/features/shared/action";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";
import { PASSWORD_MIN_LENGTH } from "@/server/auth/better-auth";
import { getSessionUser } from "@/server/auth/session";
import { getEnv, turnstileConfig } from "@/server/platform/env";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/sign-up">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Auth" });
  return { title: t("signUpTitle") };
}

export default async function SignUpPage({ params, searchParams }: PageProps<"/[locale]/sign-up">) {
  const locale = await pageLocale(params);
  const next = SafeNext.parse((await searchParams).next);
  if (await getSessionUser()) redirect(next ?? `/${locale}/b`);
  const t = await getTranslations({ locale, namespace: "Auth" });
  const turnstile = turnstileConfig(getEnv());

  return (
    <>
      <h1 className="text-heading font-semibold md:text-page">{t("signUpTitle")}</h1>
      <p className="text-ink-muted">{typeset(locale, t("signUpLede"))}</p>
      <SignUpForm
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
          submit: t("submitSignUp"),
          turnstile: t("turnstile"),
        }}
      />
      <p className="text-sm">
        <Link
          className={linkClass}
          href={next ? `/${locale}/sign-in?next=${encodeURIComponent(next)}` : `/${locale}/sign-in`}
        >
          {t("toSignIn")}
        </Link>
      </p>
    </>
  );
}

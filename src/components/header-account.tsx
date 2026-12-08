import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import { SignInLink } from "@/components/sign-in-link";
import type { Locale } from "@/i18n/routing";
import { systemMessages } from "@/i18n/system-messages";
import { getSessionUser } from "@/server/auth/session";

/**
 * The site-chrome header action (04-screens § 17, design review M1, B-1):
 * signed out, "Přihlásit se"; signed in, a way into the app and the account
 * menu. `inApp` hides the "open the app" link on the buildings list itself.
 */
export async function HeaderAccount({
  locale,
  inApp = false,
}: {
  locale: Locale;
  inApp?: boolean;
}) {
  const [user, t] = await Promise.all([
    getSessionUser(),
    getTranslations({ locale, namespace: "Nav" }),
  ]);
  if (!user) {
    return (
      <SignInLink locale={locale} className="btn btn-secondary btn-sm">
        {t("signIn")}
      </SignInLink>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {inApp ? null : (
        <Link href={`/${locale}/b`} className="btn btn-secondary btn-sm">
          {t("openApp")}
        </Link>
      )}
      <AccountMenu
        locale={locale}
        user={user}
        allBuildings
        placement="bar"
        labels={{
          account: t("account", { name: user.name }),
          allBuildings: t("otherBuildings"),
          language: systemMessages[locale].switchLanguage,
          signOut: t("signOut"),
        }}
      />
    </div>
  );
}

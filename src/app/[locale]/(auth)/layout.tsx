import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { pageLocale } from "@/i18n/locale";

// Sign-in, sign-up and invite: one column of 24 rem in the site chrome (04-screens § 2).
export default async function AuthLayout({ children, params }: LayoutProps<"/[locale]">) {
  const locale = await pageLocale(params);
  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main id="content" className={`${pageMainClass} py-10 md:py-16`}>
        <div className="flex max-w-96 flex-col gap-6">{children}</div>
      </main>
    </SiteChrome>
  );
}

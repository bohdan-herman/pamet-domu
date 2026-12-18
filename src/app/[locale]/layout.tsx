import "@/styles/globals.css";
import type { Metadata, Viewport } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Public_Sans, Source_Serif_4 } from "next/font/google";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { routing } from "@/i18n/routing";

const sans = Public_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-public-sans",
  display: "swap",
});
// Serif is the documents' voice (quotes); no page needs it above the fold yet.
const serif = Source_Serif_4({
  subsets: ["latin", "latin-ext"],
  variable: "--font-source-serif",
  display: "swap",
  axes: ["opsz"],
  preload: false,
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#141210" },
  ],
};

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "Metadata" });
  // Pages name themselves: "‹Screen› – Paměť domu" (04-screens, global rules).
  return {
    title: { template: t("titleTemplate"), default: "Paměť domu" },
    description: t("description"),
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // The CSP nonce is added per request in worker.ts; Next.js applies it only
  // while rendering at request time, so no page may be prerendered.
  await connection();

  // suppressHydrationWarning: the invite page's inline script may mark <html>
  // before hydration (data-invite-link); it reaches this element only.
  return (
    <html lang={locale} className={`${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

import { ArrowDown, LockKeyhole } from "lucide-react";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HeaderAccount } from "@/components/header-account";
import { linkClass, pageMainClass, SiteChrome } from "@/components/site-chrome";
import { TryDemo } from "@/features/demo/components/try-demo";
import { routing, type Locale } from "@/i18n/routing";
import { typeset } from "@/lib/typeset";
import { demoConfig, getEnv, turnstileConfig } from "@/server/platform/env";

export async function generateMetadata({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return { title: { absolute: t("landingTitle") } };
}

type Source = { label: string; board?: boolean };

/** Numbered sources under an answer, as Ask shows them (C§22.4); board-only marked. */
function Sources({
  sources,
  label,
  boardOnly,
}: {
  sources: Source[];
  label: string;
  boardOnly: string;
}) {
  return (
    <ol aria-label={label} className="flex flex-col gap-1.5 text-sm">
      {sources.map((source, index) => (
        <li key={source.label} className="flex items-baseline gap-2">
          {/* One lock per row: the "Jen výbor" mark carries it (design re-check N-11). */}
          <span className="cite ml-0" {...(source.board ? { "data-vis": "board" } : {})}>
            {index + 1}
          </span>
          <span>
            {source.label}
            {source.board ? (
              <span className="ml-2 inline-flex items-center gap-1 text-caption font-medium whitespace-nowrap text-ink">
                <LockKeyhole aria-hidden className="size-3.5" strokeWidth={1.75} />
                {boardOnly}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

const sectionClass = "border-t border-line py-12 md:py-16";
const h2Class = "text-title font-semibold md:text-heading";

/**
 * The landing (04-screens § 1, M7.4): what it does, "Vyzkoušet demo", an
 * answer with its sources, how permissions shape answers, verified facts,
 * assistants, the honesty notes and the way in for real buildings. Server
 * rendered; the demo button is the only client island and the answer is
 * HTML, not a screenshot, so the hero text is the LCP element.
 */
export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = (await params) as { locale: Locale };
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "Landing" });
  const env = getEnv();
  const demo = demoConfig(env);
  const turnstile = turnstileConfig(env);
  const ty = (text: string) => typeset(locale, text);

  const janaSources: Source[] = [{ label: t("sourceResolution") }, { label: t("sourceBylaws") }];
  const marekSources: Source[] = [...janaSources, { label: t("sourceBoardMinutes"), board: true }];

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main id="content" className={pageMainClass}>
        <section className="grid gap-10 py-12 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
          <div className="flex flex-col gap-6">
            <h1 className="max-w-reading text-hero font-semibold text-balance">{ty(t("title"))}</h1>
            <p className="max-w-reading text-intro text-ink-muted">{ty(t("lede"))}</p>
            <div id="demo" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                {demo.enabled ? (
                  <TryDemo
                    locale={locale}
                    turnstileSiteKey={turnstile.mode === "enforce" ? turnstile.siteKey : null}
                    labels={{
                      tryDemo: t("tryDemo"),
                      starting: t("starting"),
                      startingSlow: t("startingSlow"),
                      turnstile: t("turnstile"),
                      rateLimited: t("rateLimited"),
                      full: t("full"),
                      error: t("error"),
                      retry: t("retry"),
                      offline: t("offline"),
                    }}
                  />
                ) : null}
                <a href="#how" className={`${linkClass} gap-1`}>
                  {t("howLink")}
                  <ArrowDown aria-hidden className="size-4" strokeWidth={1.75} />
                </a>
              </div>
              <p className="text-sm text-ink-muted">{ty(t("disclosure"))}</p>
            </div>
          </div>

          <figure className="flex flex-col gap-4 rounded-container border border-line bg-surface p-5">
            <figcaption className="text-caption text-ink-muted">{t("specimenLabel")}</figcaption>
            <p className="self-end rounded-container bg-subtle px-3 py-2 text-sm">
              {t("question")}
            </p>
            <p className="text-base">{ty(t("answer"))}</p>
            <Sources sources={janaSources} label={t("sourcesLabel")} boardOnly={t("boardOnly")} />
            <p className="text-caption text-ink-muted">{ty(t("answerNote"))}</p>
          </figure>
        </section>

        <section id="how" aria-labelledby="how-title" className={sectionClass}>
          <h2 id="how-title" className={h2Class}>
            {t("howTitle")}
          </h2>
          <p className="mt-3 max-w-reading">{ty(t("howBody"))}</p>
        </section>

        <section aria-labelledby="same-title" className={sectionClass}>
          <h2 id="same-title" className={h2Class}>
            {t("sameTitle")}
          </h2>
          <p className="mt-3 max-w-reading">{ty(t("sameBody"))}</p>
          <p className="mt-6 text-sm font-medium">{t("quoted", { question: t("question") })}</p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {(
              [
                [t("jana"), t("janaSees"), janaSources],
                [t("marek"), t("marekSees"), marekSources],
              ] as const
            ).map(([who, sees, sources]) => (
              <div
                key={who}
                className="flex flex-col gap-3 rounded-container border border-line p-4"
              >
                <div>
                  <h3 className="font-semibold">{who}</h3>
                  <p className="text-sm text-ink-muted">{ty(sees)}</p>
                </div>
                <Sources
                  sources={[...sources]}
                  label={t("sourcesLabel")}
                  boardOnly={t("boardOnly")}
                />
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="fields-title" className={sectionClass}>
          <h2 id="fields-title" className={h2Class}>
            {t("fieldsTitle")}
          </h2>
          <p className="mt-3 max-w-reading">{ty(t("fieldsBody"))}</p>
          <FieldBadges locale={locale} />
        </section>

        <section aria-labelledby="assistants-title" className={sectionClass}>
          <h2 id="assistants-title" className={h2Class}>
            {t("assistantsTitle")}
          </h2>
          <p className="mt-3 max-w-reading">{ty(t("assistantsBody"))}</p>
        </section>

        <section id="privacy" aria-labelledby="honesty-title" className={sectionClass}>
          <h2 id="honesty-title" className={h2Class}>
            {t("honestyTitle")}
          </h2>
          <ul className="mt-3 flex max-w-reading list-disc flex-col gap-2 pl-5">
            <li>{ty(t("honestySynthetic"))}</li>
            <li>{ty(t("honestyLegal"))}</li>
            <li>{ty(t("honestyPrivacy"))}</li>
          </ul>
        </section>

        <section aria-labelledby="real-title" className={sectionClass}>
          <h2 id="real-title" className={h2Class}>
            {t("realTitle")}
          </h2>
          <p className="mt-3 max-w-reading">{ty(t("realBody"))}</p>
          <p className="mt-4 flex flex-wrap gap-x-6">
            <Link className={linkClass} href={`/${locale}/sign-in`}>
              {t("signIn")}
            </Link>
            <Link className={linkClass} href={`/${locale}/sign-up`}>
              {t("signUp")}
            </Link>
          </p>
        </section>
      </main>
    </SiteChrome>
  );
}

/** The three verification badges of review (C§13), explained in one line each. */
async function FieldBadges({ locale }: { locale: Locale }) {
  const [t, te] = await Promise.all([
    getTranslations({ locale, namespace: "Landing" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const rows = [
    ["badge-success", te("badge.verified"), t("fieldVerified")],
    ["badge-warning", te("badge.citation"), t("fieldCitation")],
    ["badge-neutral", te("badge.unverified"), t("fieldUnverified")],
  ] as const;
  return (
    <dl className="mt-4 flex max-w-reading flex-col gap-2">
      {rows.map(([tone, badge, text]) => (
        <div key={badge} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3">
          <dt className={`badge ${tone}`}>{badge}</dt>
          <dd className="text-sm">{typeset(locale, text)}</dd>
        </div>
      ))}
    </dl>
  );
}

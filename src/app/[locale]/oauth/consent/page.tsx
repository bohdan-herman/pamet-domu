import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { Alert } from "@/components/ui/form-alert";
import { ConsentForm } from "@/features/mcp/components/consent-form";
import { metadataClientHost, requestedScopes } from "@/features/mcp/scopes";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";
import { userOnPage } from "@/server/auth/pages";
import { getOAuthServerAuth } from "@/server/auth/session";
import { listMyBuildings } from "@/server/dal/buildings";
import { getEnv } from "@/server/platform/env";

type Props = PageProps<"/[locale]/oauth/consent">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "OAuth" });
  return { title: t("pageTitle") };
}

/**
 * OAuth consent for an MCP client (04-screens § 15, ADR 0010): which
 * application (a Client ID Metadata Document client by its address, a
 * dynamically registered one with a warning), where it returns, one
 * building, reading (always) and creating requests (opt-in). The query is
 * Better Auth's signed authorize request; it is checked here and again
 * when the answer is posted.
 */
export default async function ConsentPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const auth = getOAuthServerAuth();
  if (!auth) notFound();
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : [value ?? ""]) query.append(name, item);
  }
  const oauthQuery = query.toString();
  const user = await userOnPage(locale, `/${locale}/oauth/consent`);
  const t = await getTranslations({ locale, namespace: "OAuth" });

  const valid = await verifyOAuthQueryParams(oauthQuery, getEnv().BETTER_AUTH_SECRET);
  const client = valid
    ? await auth.api
        .getOAuthClientPublic({
          query: { client_id: query.get("client_id") ?? "" },
          headers: await headers(),
        })
        .catch(() => null)
    : null;
  const buildings = client ? await listMyBuildings(user) : [];
  const clientId = query.get("client_id") ?? "";
  const name = client?.client_name ?? clientId;
  const clientHost = metadataClientHost(clientId);
  const redirectHost = URL.parse(query.get("redirect_uri") ?? "")?.host ?? "";
  const asksWrite = requestedScopes(query).includes("requests:write");

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main id="content" className={`${pageMainClass} py-10 md:py-16`}>
        <div className="flex max-w-md flex-col gap-6">
          <h1 className="text-heading font-semibold text-balance md:text-page">
            {t("title", { client: name })}
          </h1>
          {!client ? (
            <Alert tone="danger">{typeset(locale, t("invalid"))}</Alert>
          ) : buildings.length === 0 ? (
            <Alert tone="danger">{typeset(locale, t("noBuilding"))}</Alert>
          ) : (
            <>
              <dl className="flex flex-col gap-3 text-sm">
                {clientHost ? (
                  <div>
                    <dt className="text-ink-muted">{t("clientAddress")}</dt>
                    <dd className="font-mono">{clientHost}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-ink-muted">{t("redirect")}</dt>
                  <dd className="font-mono">{redirectHost}</dd>
                </div>
              </dl>
              {clientHost ? null : <Alert tone="info">{typeset(locale, t("unknown"))}</Alert>}
              <ConsentForm
                locale={locale}
                oauthQuery={oauthQuery}
                buildings={buildings.map((b) => ({
                  id: b.id,
                  name: b.name,
                  detail: [b.city, b.role === "board" ? t("roleBoard") : t("roleOwner")]
                    .filter(Boolean)
                    .join(" · "),
                }))}
                asksWrite={asksWrite}
                labels={{
                  building: t("building"),
                  buildingHint: t("buildingHint"),
                  permissions: t("permissions"),
                  scopeRead: typeset(locale, t("scopeRead")),
                  scopeReadRequired: t("scopeReadRequired"),
                  scopeWrite: typeset(locale, t("scopeWrite")),
                  scopeWriteHint: typeset(locale, t("scopeWriteHint")),
                  allow: t("allow"),
                  deny: t("deny"),
                }}
              />
              <p className="text-sm text-ink-muted">
                {typeset(locale, t("same", { client: name }))}
              </p>
            </>
          )}
        </div>
      </main>
    </SiteChrome>
  );
}

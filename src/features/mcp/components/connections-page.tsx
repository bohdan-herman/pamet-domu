import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/form-alert";
import { Toaster } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { formatAgo, formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { MCP_WRITE_SCOPE } from "@/server/auth/better-auth";
import type { SessionUser } from "@/server/auth/session";
import { listMyMcpConnections } from "@/server/dal/mcp-connections";
import { CopyText } from "./copy-text";
import { DisconnectButton } from "./disconnect-button";

/**
 * Settings → Connected assistants (04-screens § 15, US-16): the member's
 * own grants in every building, each with what it may do, when it was
 * given and last used, and [Odpojit]; then how to connect, with the MCP
 * address to copy. The empty state's [Jak připojit] jumps to that section.
 */
export async function ConnectionsPage({
  locale,
  user,
  mcpUrl,
}: {
  locale: Locale;
  user: SessionUser;
  /** The /mcp address, or null while the OAuth server is off. */
  mcpUrl: string | null;
}) {
  const [t, connections] = await Promise.all([
    getTranslations({ locale, namespace: "Connections" }),
    listMyMcpConnections(user),
  ]);
  const now = new Date();

  // MCP off and nothing connected: one empty state, no link to a section
  // that only says "off" (design review M8, m-5).
  if (!mcpUrl && connections.length === 0) {
    return (
      <section aria-labelledby="connections-title" className="flex max-w-md flex-col gap-2">
        <h2 id="connections-title" className="text-title font-semibold">
          {typeset(locale, t("offTitle"))}
        </h2>
        <p className="text-sm text-ink-muted">{typeset(locale, t("offBody"))}</p>
      </section>
    );
  }

  return (
    <div className="flex max-w-content flex-col gap-10">
      <section aria-labelledby="connections-title" className="flex flex-col gap-3">
        <h2 id="connections-title" className="text-title font-semibold">
          {t("title")}
        </h2>
        {connections.length === 0 ? (
          <div className="flex max-w-md flex-col gap-2">
            <p className="text-sm">{typeset(locale, t("empty"))}</p>
            <a
              href="#how-to-connect"
              className="self-start text-sm text-accent-ink underline-offset-2 hover:underline"
            >
              {t("howTo")}
            </a>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {connections.map((c) => {
              const name = c.clientName || t("unnamed");
              return (
                <li
                  key={c.id}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-semibold break-words">
                      {name}
                      <span className="font-normal text-ink-muted"> · {c.buildingName}</span>
                    </p>
                    <p className="text-sm">
                      {[t("scopeRead"), c.scopes.includes(MCP_WRITE_SCOPE) ? t("scopeWrite") : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {[
                        t("connectedOn", { date: formatDate(locale, c.grantedAt) }),
                        c.lastUsedAt
                          ? t("lastUsed", { ago: formatAgo(locale, c.lastUsedAt, now) })
                          : t("neverUsed"),
                      ].join(" · ")}
                    </p>
                  </div>
                  <DisconnectButton
                    locale={locale}
                    connectionId={c.id}
                    labels={{
                      disconnect: t("disconnect"),
                      disconnectNamed: t("disconnectNamed", {
                        client: name,
                        building: c.buildingName,
                      }),
                      title: t("confirmTitle", { client: name }),
                      body: t("confirmBody"),
                      confirm: t("disconnect"),
                      keep: t("keep"),
                    }}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section id="how-to-connect" aria-labelledby="how-to-title" className="flex flex-col gap-3">
        <h2 id="how-to-title" className="text-title font-semibold">
          {t("howToTitle")}
        </h2>
        {mcpUrl ? (
          <>
            <ol className="flex max-w-reading list-decimal flex-col gap-2 pl-5 text-sm">
              <li>{typeset(locale, t("step1"))}</li>
              <li className="flex flex-col gap-2">
                {typeset(locale, t("step2"))}
                <CopyText
                  text={mcpUrl}
                  labels={{ copy: t("copy"), copied: t("copied"), address: t("address") }}
                />
              </li>
              <li>{typeset(locale, t("step3"))}</li>
            </ol>
            <p className="max-w-reading text-caption text-ink-muted">
              {typeset(locale, t("privacy"))}
            </p>
          </>
        ) : (
          <Alert tone="info">{typeset(locale, t("unavailable"))}</Alert>
        )}
      </section>
      <Toaster />
    </div>
  );
}

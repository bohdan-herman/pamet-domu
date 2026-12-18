// The OAuth side of an MCP client (ADR 0010), shared by the local smoke
// script and the CI token step: discovery from the 401 challenge, dynamic
// registration of a public loopback client, an authorize URL with PKCE S256
// and `resource`, and the token endpoint.
import { createHash, randomBytes } from "node:crypto";
import type { Browser, Page } from "@playwright/test";

export const REDIRECT = "http://127.0.0.1:47123/callback";
export const MCP_SCOPE = "documents:read requests:write offline_access";

export interface AuthorizationServer {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
  code_challenge_methods_supported: string[];
  token_endpoint_auth_methods_supported: string[];
  authorization_response_iss_parameter_supported?: boolean;
  client_id_metadata_document_supported?: boolean;
}

export interface Tokens {
  access_token: string;
  refresh_token?: string;
  token_type: string;
}

export async function json<T>(response: Response): Promise<T> {
  if (!response.ok)
    throw new Error(`${response.url} → ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

/** 401 from /mcp → protected-resource metadata (RFC 9728) → AS metadata (RFC 8414). */
export async function discover(mcpUrl: string) {
  const challenge = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const wwwAuthenticate = challenge.headers.get("www-authenticate") ?? "";
  const prmUrl = /resource_metadata="([^"]+)"/.exec(wwwAuthenticate)?.[1];
  if (challenge.status !== 401 || !prmUrl)
    throw new Error(`no OAuth challenge from ${mcpUrl}: ${challenge.status} ${wwwAuthenticate}`);
  const prm = await json<{ resource: string; authorization_servers: string[] }>(
    await fetch(prmUrl),
  );
  const issuer = new URL(prm.authorization_servers[0] ?? "");
  const as = await json<AuthorizationServer>(
    await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`),
  );
  return { challenge, wwwAuthenticate, prm, issuer, as };
}

/** Dynamic registration (RFC 7591) of a public client with a loopback redirect. */
export async function registerClient(as: AuthorizationServer, name: string): Promise<string> {
  const client = await json<{ client_id: string }>(
    await fetch(as.registration_endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: MCP_SCOPE,
      }),
    }),
  );
  return client.client_id;
}

/** An authorize URL with PKCE S256 and the MCP resource, and its verifier. */
export function authorizeRequest(as: AuthorizationServer, clientId: string, resource: string) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const url = new URL(as.authorization_endpoint);
  for (const [name, value] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: MCP_SCOPE,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource,
  })) {
    url.searchParams.set(name, value);
  }
  return { url, verifier, state };
}

export function tokenRequest(as: AuthorizationServer, body: Record<string, string>) {
  return fetch(as.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
}

export function exchangeCode(
  as: AuthorizationServer,
  request: { code: string; clientId: string; verifier: string; resource: string },
): Promise<Tokens> {
  return tokenRequest(as, {
    grant_type: "authorization_code",
    code: request.code,
    redirect_uri: REDIRECT,
    client_id: request.clientId,
    code_verifier: request.verifier,
    resource: request.resource,
  }).then((response) => json<Tokens>(response));
}

/** The claims of a JWT, unverified (for checks and diagnostics only). */
export function jwtParts(token: string): [Record<string, unknown>, Record<string, unknown>] {
  const [header, payload] = token
    .split(".")
    .slice(0, 2)
    .map(
      (part) => JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>,
    );
  return [header ?? {}, payload ?? {}];
}

/**
 * Signs in on our sign-in page (the authorize request lands there without a
 * session) and answers the consent screen in Czech; the member's only
 * building is preselected. Returns the redirect back to the client.
 */
export async function authorizeInBrowser(
  browser: Browser,
  authorizeUrl: URL,
  member: { email: string; password: string; allowWrite: boolean },
  onConsent?: (page: Page) => Promise<void>,
): Promise<URL> {
  const context = await browser.newContext();
  let callback: URL | undefined;
  await context.route(`${REDIRECT}**`, async (route) => {
    callback = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "done" });
  });
  const page = await context.newPage();
  await page.goto(authorizeUrl.href);
  await page.waitForURL(/\/sign-in\?next=/);
  await page.getByLabel("E-mail").fill(member.email);
  await page.getByLabel("Heslo", { exact: true }).fill(member.password);
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.waitForURL(/\/oauth\/consent\?/);
  await onConsent?.(page);
  if (member.allowWrite) await page.getByRole("checkbox", { name: /Vytvářet požadavky/ }).check();
  await page.getByRole("button", { name: "Povolit" }).click();
  await page.waitForURL(`${REDIRECT}**`);
  await context.close();
  if (!callback) throw new Error("no redirect back to the client");
  return callback;
}

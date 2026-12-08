// node scripts/spike-mcp-oauth.ts [base=http://localhost:8792]
// M1.7 spike (ADR 0010): an MCP client's whole OAuth journey against the Worker
// under workerd with MCP_OAUTH=on and the oauth_provider migration applied:
// discovery (401 → RFC 9728 → RFC 8414), dynamic registration of a public
// client, authorize with PKCE S256 and `resource`, sign-in and consent with a
// building in a real browser, the code exchange, the token's audience and
// building, then /mcp: initialize, tools/list and tools/call whoami (resolved
// through the DAL under RLS), a tampered token, and refresh-token rotation.
// Creates a throwaway account (@test.invalid) and a building in that database.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:8792";
const MCP = `${BASE}/mcp`;
const REDIRECT = "http://127.0.0.1:47123/callback";
const PASSWORD = "correct horse battery staple";
const b64url = (bytes: Buffer) => bytes.toString("base64url");

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok  ${what}`);
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok)
    throw new Error(`${response.url} → ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

const rpc = (token: string, id: number, method: string, params: object) =>
  fetch(MCP, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

/** The JSON-RPC message in a JSON or single-event SSE body. */
async function rpcResult(
  response: Response,
): Promise<{ result?: Record<string, unknown>; error?: unknown }> {
  const text = await response.text();
  const data = text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "{}");
  return JSON.parse(data) as { result?: Record<string, unknown> };
}

// 1. Discovery, starting from an unauthenticated call (MCP authorization § 2.3)
const challenge = await fetch(MCP, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});
const wwwAuthenticate = challenge.headers.get("www-authenticate") ?? "";
check(challenge.status === 401, "/mcp without a token → 401");
const prmUrl = /resource_metadata="([^"]+)"/.exec(wwwAuthenticate)?.[1];
check(prmUrl, `WWW-Authenticate names the resource metadata (${wwwAuthenticate})`);
const prm = await json<{ resource: string; authorization_servers: string[] }>(await fetch(prmUrl));
check(prm.resource === MCP, "protected-resource metadata: resource = MCP URL");
const issuer = new URL(prm.authorization_servers[0] ?? "");
const as = await json<Record<string, unknown>>(
  await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`),
);
check(as.issuer === issuer.href, "authorization-server metadata: issuer");
check((as.code_challenge_methods_supported as string[]).includes("S256"), "AS metadata: PKCE S256");
check(
  (as.token_endpoint_auth_methods_supported as string[]).includes("none"),
  "AS metadata: public clients",
);
check(
  as.authorization_response_iss_parameter_supported === true,
  "AS metadata: iss in responses (RFC 9207)",
);

// 2. Dynamic client registration (DCR) of a public client with a loopback redirect
const client = await json<{ client_id: string }>(
  await fetch(String(as.registration_endpoint), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "M1.7 spike client",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: "documents:read offline_access",
    }),
  }),
);
check(client.client_id, "client registered (DCR, token_endpoint_auth_method none)");

// 3. A member with a building, then authorize in a fresh browser: sign-in, consent
const verifier = b64url(randomBytes(32));
const state = b64url(randomBytes(16));
const authorize = new URL(String(as.authorization_endpoint));
for (const [name, value] of Object.entries({
  response_type: "code",
  client_id: client.client_id,
  redirect_uri: REDIRECT,
  scope: "documents:read offline_access",
  state,
  code_challenge: b64url(createHash("sha256").update(verifier).digest()),
  code_challenge_method: "S256",
  resource: MCP,
})) {
  authorize.searchParams.set(name, value);
}

const browser = await chromium.launch();
const email = `spike-${randomUUID()}@test.invalid`;
const setup = await (await browser.newContext({ baseURL: BASE })).newPage();
await setup.goto("/cs/sign-up");
await setup.getByLabel("Jméno a příjmení").fill("Spike Member");
await setup.getByLabel("E-mail").fill(email);
await setup.getByLabel("Heslo", { exact: true }).fill(PASSWORD);
if (await setup.locator('input[name="turnstileToken"]').count()) {
  await setup.waitForFunction(
    () => document.querySelector<HTMLInputElement>('input[name="turnstileToken"]')?.value,
  );
}
await setup.getByRole("button", { name: "Vytvořit účet" }).click();
await setup.getByRole("link", { name: "Založit dům" }).click();
await setup.getByLabel("Název domu").fill("Dům pro MCP spike");
await setup.getByRole("button", { name: "Založit dům" }).click();
await setup.getByRole("heading", { level: 1, name: "Dům pro MCP spike" }).waitFor();
const buildingId = /\/b\/([0-9a-f-]{36})/.exec(setup.url())?.[1];
check(buildingId, "member created a building");

const context = await browser.newContext({ baseURL: BASE });
let callback: URL | undefined;
await context.route(`${REDIRECT}**`, async (route) => {
  callback = new URL(route.request().url());
  await route.fulfill({ status: 200, contentType: "text/plain", body: "done" });
});
const page = await context.newPage();
await page.goto(authorize.href);
await page.waitForURL(
  /\/sign-in\?next=%2Fcs%2Foauth%2Fcontinue|\/sign-in\?next=\/cs\/oauth\/continue/,
);
check(true, "authorize without a session → our sign-in page");
await page.getByLabel("E-mail").fill(email);
await page.getByLabel("Heslo", { exact: true }).fill(PASSWORD);
await page.getByRole("button", { name: "Přihlásit se" }).click();
await page.waitForURL(/\/oauth\/consent\?/);
check(
  await page.getByRole("heading", { name: /M1\.7 spike client chce přístup/ }).isVisible(),
  "consent screen names the client",
);
await page.getByRole("button", { name: "Povolit" }).click(); // no building chosen yet? one building → preselected
await page.waitForURL(`${REDIRECT}**`);
check(callback?.searchParams.get("state") === state, "redirected back with the same state");
check(callback?.searchParams.get("iss") === issuer.href, "iss in the authorization response");
const code = callback?.searchParams.get("code");
check(code, "authorization code issued");

// 4. Code → tokens (PKCE verifier, resource)
const tokenRequest = (body: Record<string, string>) =>
  fetch(String(as.token_endpoint), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
const tokens = await json<{ access_token: string; refresh_token?: string; token_type: string }>(
  await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT,
    client_id: client.client_id,
    code_verifier: verifier,
    resource: MCP,
  }),
);
const [header, payload] = tokens.access_token
  .split(".")
  .slice(0, 2)
  .map((part) => JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>);
check(header?.typ === "at+jwt", `access token is a JWT (alg ${String(header?.alg)}, typ at+jwt)`);
const audience = ([] as unknown[]).concat(payload?.aud);
check(audience.length === 1 && audience[0] === MCP, `aud = ${MCP}`);
check(payload?.iss === issuer.href, "iss = the authorization server");
check(payload?.building_id === buildingId, "the token is bound to the chosen building");
check(tokens.refresh_token, "refresh token issued (offline_access)");

// 5. /mcp with the token: initialize, tools/list, whoami through the DAL and RLS
const init = await rpcResult(
  await rpc(tokens.access_token, 1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "m1.7-spike", version: "0" },
  }),
);
check(
  init.result?.protocolVersion,
  `initialize (2025-era client) → ${String(init.result?.protocolVersion)}`,
);
const tools = await rpcResult(await rpc(tokens.access_token, 2, "tools/list", {}));
const whoamiTool = (
  tools.result?.tools as { name: string; annotations?: Record<string, unknown> }[]
).find((t) => t.name === "whoami");
check(whoamiTool?.annotations?.readOnlyHint === true, "tools/list: whoami, readOnlyHint");
const whoami = await rpcResult(
  await rpc(tokens.access_token, 3, "tools/call", { name: "whoami", arguments: {} }),
);
const result = whoami.result?.structuredContent as {
  building?: { id: string; name: string };
  role?: string;
};
check(
  result?.building?.id === buildingId && result.building.name === "Dům pro MCP spike",
  "whoami: the building, read under RLS",
);
check(result?.role === "board", "whoami: the live role");

const tampered = `${tokens.access_token.slice(0, -2)}AA`;
check((await rpc(tampered, 4, "tools/list", {})).status === 401, "a tampered token → 401");

// 6. Refresh-token rotation
const refreshed = await json<{ access_token: string; refresh_token?: string }>(
  await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
    client_id: client.client_id,
    resource: MCP,
  }),
);
check(
  refreshed.refresh_token && refreshed.refresh_token !== tokens.refresh_token,
  "refresh rotates the refresh token",
);
const again = await rpcResult(
  await rpc(refreshed.access_token, 5, "tools/call", { name: "whoami", arguments: {} }),
);
check(
  (again.result?.structuredContent as { building?: { id: string } })?.building?.id === buildingId,
  "the refreshed token works",
);

await browser.close();
console.log("\nM1.7 spike: all checks passed");

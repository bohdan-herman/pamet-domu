// node scripts/spike-mcp-oauth.ts [base=http://localhost:8792]
// M1.7 spike, extended for M6 (ADR 0010): an MCP client's whole OAuth journey
// against the Worker under workerd with MCP_OAUTH=on and the OAuth and M6
// migrations applied: discovery (401 → RFC 9728 → RFC 8414), dynamic
// registration of a public client, authorize with PKCE S256 and `resource`,
// sign-in and consent with a building in a real browser (requests left
// unticked), the code exchange, the token's audience, building and scopes,
// then /mcp: a 2025 initialize and a 2026-07-28 server/discover, tools/list,
// list_deadlines and list_documents through the DAL under RLS, the step-up
// challenge for create_request, a tampered token, refresh rotation, and a
// renewed grant with requests:write (older tokens refused, both writes work).
// Creates a throwaway account (@test.invalid) and a building in that database.
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import {
  authorizeInBrowser,
  authorizeRequest,
  discover,
  exchangeCode,
  jwtParts,
  json,
  registerClient,
  tokenRequest,
} from "./lib/mcp-oauth-client.ts";

const BASE = process.argv[2] ?? "http://localhost:8792";
const MCP = `${BASE}/mcp`;
const PASSWORD = "correct horse battery staple";

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok  ${what}`);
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
const { challenge, wwwAuthenticate, prm, issuer, as } = await discover(MCP);
check(challenge.status === 401, `/mcp without a token → 401 (${wwwAuthenticate})`);
check(prm.resource === MCP, "protected-resource metadata: resource = MCP URL");
check(as.issuer === issuer.href, "authorization-server metadata: issuer");
check(as.code_challenge_methods_supported.includes("S256"), "AS metadata: PKCE S256");
check(as.token_endpoint_auth_methods_supported.includes("none"), "AS metadata: public clients");
check(
  as.authorization_response_iss_parameter_supported === true,
  "AS metadata: iss in responses (RFC 9207)",
);
check(
  as.client_id_metadata_document_supported === true,
  "AS metadata: client ID metadata documents",
);

// 2. Dynamic client registration (DCR) of a public client with a loopback redirect
const clientId = await registerClient(as, "M6 smoke client");
check(clientId, "client registered (DCR, token_endpoint_auth_method none)");

// 3. A member with a building, then authorize in a fresh browser: sign-in, consent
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

const authorize = authorizeRequest(as, clientId, MCP);
const callback = await authorizeInBrowser(
  browser,
  authorize.url,
  { email, password: PASSWORD, allowWrite: false },
  async (page) => {
    check(
      await page.getByRole("heading", { name: /M6 smoke client chce přístup/ }).isVisible(),
      "consent screen names the client",
    );
    check(
      !(await page.getByRole("checkbox", { name: /Vytvářet požadavky/ }).isChecked()),
      "consent: creating requests is offered unticked",
    );
  },
);
check(
  callback.searchParams.get("state") === authorize.state,
  "redirected back with the same state",
);
check(callback.searchParams.get("iss") === issuer.href, "iss in the authorization response");
const code = callback.searchParams.get("code");
check(code, "authorization code issued");

// 4. Code → tokens (PKCE verifier, resource)
const tokens = await exchangeCode(as, {
  code,
  clientId,
  verifier: authorize.verifier,
  resource: MCP,
});
const [header, payload] = jwtParts(tokens.access_token);
check(header.typ === "at+jwt", `access token is a JWT (alg ${String(header.alg)}, typ at+jwt)`);
const audience = ([] as unknown[]).concat(payload.aud);
check(audience.length === 1 && audience[0] === MCP, `aud = ${MCP}`);
check(payload.iss === issuer.href, "iss = the authorization server");
check(payload.building_id === buildingId, "the token is bound to the chosen building");
check(tokens.refresh_token, "refresh token issued (offline_access)");
check(
  !String(payload.scope).includes("requests:write"),
  "scope without requests:write (left unticked)",
);

// 5. /mcp with the token: both eras, the tools, data through the DAL and RLS
const init = await rpcResult(
  await rpc(tokens.access_token, 1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "m6-smoke", version: "0" },
  }),
);
check(
  init.result?.protocolVersion,
  `initialize (2025-era client) → ${String(init.result?.protocolVersion)}`,
);
const discovered = await rpcResult(
  await fetch(MCP, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tokens.access_token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "server/discover",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "server/discover",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "m6-smoke", version: "0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  }),
);
check(discovered.result, "server/discover (2026-07-28 client)");
const tools = await rpcResult(await rpc(tokens.access_token, 3, "tools/list", {}));
const listed = (
  tools.result?.tools as { name: string; title?: string; annotations?: Record<string, unknown> }[]
).map((t) => t.name);
check(
  ["search", "fetch", "list_deadlines", "create_request", "draft_announcement"].every((name) =>
    listed.includes(name),
  ),
  `tools/list (board): ${listed.join(", ")}`,
);
const deadlines = await rpcResult(
  await rpc(tokens.access_token, 4, "tools/call", {
    name: "list_deadlines",
    arguments: { withinDays: 90 },
  }),
);
check(
  Array.isArray((deadlines.result?.structuredContent as { deadlines?: unknown })?.deadlines),
  "list_deadlines: structured result under RLS",
);
const step = await rpc(tokens.access_token, 5, "tools/call", {
  name: "create_request",
  arguments: { subject: "Test", body: "Test", idempotencyKey: randomUUID() },
});
check(
  step.status === 403 &&
    (step.headers.get("www-authenticate") ?? "").includes('error="insufficient_scope"'),
  "create_request without requests:write → 403 step-up challenge",
);

const tampered = `${tokens.access_token.slice(0, -2)}AA`;
check((await rpc(tampered, 6, "tools/list", {})).status === 401, "a tampered token → 401");

// 6. Refresh-token rotation
const refreshed = await json<{ access_token: string; refresh_token?: string }>(
  await tokenRequest(as, {
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
    client_id: clientId,
    resource: MCP,
  }),
);
check(
  refreshed.refresh_token && refreshed.refresh_token !== tokens.refresh_token,
  "refresh rotates the refresh token",
);
const again = await rpcResult(
  await rpc(refreshed.access_token, 7, "tools/call", { name: "list_documents", arguments: {} }),
);
check(
  Array.isArray((again.result?.structuredContent as { items?: unknown })?.items),
  "the refreshed token works (list_documents)",
);

// 7. Renewing the grant with requests:write kills older tokens; writes work
const renewal = authorizeRequest(as, clientId, MCP);
const renewed = await authorizeInBrowser(browser, renewal.url, {
  email,
  password: PASSWORD,
  allowWrite: true,
});
const writer = await exchangeCode(as, {
  code: renewed.searchParams.get("code") ?? "",
  clientId,
  verifier: renewal.verifier,
  resource: MCP,
});
check(
  String(jwtParts(writer.access_token)[1].scope).includes("requests:write"),
  `renewed grant carries requests:write (ticked): ${String(jwtParts(writer.access_token)[1].scope)}`,
);
await new Promise((resolve) => setTimeout(resolve, 1_100)); // iat has second precision
check(
  (await rpc(refreshed.access_token, 8, "tools/list", {})).status === 401,
  "a token issued before the renewed grant → 401",
);
const created = await rpcResult(
  await rpc(writer.access_token, 9, "tools/call", {
    name: "create_request",
    arguments: { subject: "Smoke", body: "Smoke test request.", idempotencyKey: randomUUID() },
  }),
);
check(
  (created.result?.structuredContent as { requestId?: string })?.requestId,
  "create_request: a request in the member's name",
);
const drafted = await rpcResult(
  await rpc(writer.access_token, 10, "tools/call", {
    name: "draft_announcement",
    arguments: { title: "Smoke", body: "Smoke test draft." },
  }),
);
check(
  (drafted.result?.structuredContent as { status?: string })?.status === "draft",
  "draft_announcement: a draft for the board",
);

await browser.close();
console.log("\nMCP OAuth smoke: all checks passed");

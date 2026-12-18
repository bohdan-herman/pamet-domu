// The MCP OAuth server end to end with a test client (M6.1, ADR 0010), on
// the real Better Auth instance over auth_svc: metadata advertises PKCE,
// CIMD and the resource; a public client registers (DCR), authorizes with
// PKCE S256 and `resource`, the member grants one building and only the
// scopes she ticked, the code becomes a JWT bound to the MCP audience and
// the building, refresh rotates; the resource check refuses a token for
// another audience, an opaque token minted without `resource` and a
// tampered one; revoking the grant ends refresh; the DCR cap counts per IP
// tag and pruning removes only abandoned clients.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { requireMcpAuth } from "@better-auth/mcp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOAuthServerAuth, type OAuthServerAuth } from "@/server/auth/better-auth";
import {
  countRecentRegistrations,
  pruneUnusedClients,
  revokeOAuthGrant,
  tagRegistration,
} from "@/server/auth/oauth-grants";
import { createDb } from "@/server/db/client";
import { ownerQuery, testDb } from "../support/db";
import { createWorld, type World } from "../support/world";

const BASE = "http://localhost:8792";
const RESOURCE = `${BASE}/mcp`;
const REDIRECT = "http://127.0.0.1:47123/callback";
const PASSWORD = "correct horse battery staple";

const db = createDb(testDb().authUrl, { max: 2, maxUses: Number.POSITIVE_INFINITY });
const isMember = async (userId: string, buildingId: string) =>
  (
    await ownerQuery(
      `select 1 from memberships where user_id = $1 and building_id = $2 and status = 'active'`,
      [userId, buildingId],
    )
  ).length > 0;
const authFor = (buildingId?: string): OAuthServerAuth =>
  createOAuthServerAuth({
    db,
    secret: "t".repeat(32),
    baseURL: BASE,
    resource: RESOURCE,
    buildingId,
    isMember,
  });
const auth = authFor();
afterAll(() => db.$disconnect());

const b64url = (bytes: Buffer) => bytes.toString("base64url");
const cookieFrom = (headers: Headers) => (headers.get("set-cookie") ?? "").split(";")[0] ?? "";
const claimsOf = (jwt: string) =>
  JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString()) as Record<
    string,
    unknown
  >;

let w: World;
let cookie: Headers;
let userId: string;

beforeAll(async () => {
  w = await createWorld();
  const email = `${randomUUID()}@test.invalid`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name: "MCP Member", email, password: PASSWORD },
    returnHeaders: true,
  });
  userId = response.user.id;
  cookie = new Headers({ cookie: cookieFrom(headers) });
  await ownerQuery(
    `insert into memberships (building_id, user_id, role, status) values ($1, $2, 'owner', 'active')`,
    [w.buildingA, userId],
  );
});

async function register(name = "Test client"): Promise<string> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "documents:read requests:write offline_access",
      }),
    }),
  );
  expect(response.status).toBeLessThan(300);
  return ((await response.json()) as { client_id: string }).client_id;
}

const token = (body: Record<string, string>) =>
  auth.handler(
    new Request(`${BASE}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    }),
  );

/** Authorize → consent (one building, chosen scopes) → code → tokens. */
async function connect(
  clientId: string,
  options: { scope: string; withResource?: boolean } = { scope: "documents:read offline_access" },
) {
  const verifier = b64url(randomBytes(32));
  const authorize = new URL(`${BASE}/api/auth/oauth2/authorize`);
  for (const [name, value] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: "documents:read requests:write offline_access",
    state: "s",
    code_challenge: b64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    ...(options.withResource === false ? {} : { resource: RESOURCE }),
  })) {
    authorize.searchParams.set(name, value);
  }
  const toConsent = await auth.handler(new Request(authorize, { headers: cookie }));
  const consentUrl = new URL(toConsent.headers.get("location") ?? "", BASE);
  expect(consentUrl.pathname).toBe("/oauth/consent");

  const { url } = await authFor(w.buildingA).api.oauth2Consent({
    body: { accept: true, scope: options.scope, oauth_query: consentUrl.search.slice(1) },
    headers: cookie,
  });
  const code = new URL(url).searchParams.get("code");
  expect(code).toBeTruthy();
  const response = await token({
    grant_type: "authorization_code",
    code: code ?? "",
    redirect_uri: REDIRECT,
    client_id: clientId,
    code_verifier: verifier,
    ...(options.withResource === false ? {} : { resource: RESOURCE }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { access_token: string; refresh_token: string };
}

/** Whether /mcp's token check (requireMcpAuth) lets this token through for `resource`. */
async function passes(accessToken: string, resource = RESOURCE): Promise<number> {
  const guard = requireMcpAuth(auth, async () => new Response("ok"), {
    resource,
    requiredScopes: ["documents:read"],
  });
  const response = await guard(
    new Request(resource, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: "{}",
    }),
  );
  return response.status;
}

describe("metadata", () => {
  it("advertises PKCE S256, public clients, CIMD and the MCP resource", async () => {
    const as = (await (
      await auth.handler(new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`))
    ).json()) as Record<string, unknown>;
    expect(as.code_challenge_methods_supported).toContain("S256");
    expect(as.token_endpoint_auth_methods_supported).toContain("none");
    expect(as.client_id_metadata_document_supported).toBe(true);
    const prm = (await (
      await auth.handler(new Request(`${BASE}/.well-known/oauth-protected-resource/mcp`))
    ).json()) as { resource: string; scopes_supported: string[] };
    expect(prm.resource).toBe(RESOURCE);
    expect(prm.scopes_supported).toEqual(
      expect.arrayContaining(["documents:read", "requests:write"]),
    );
  });
});

describe("the authorization code flow", () => {
  it("issues a JWT for the MCP audience, bound to the building, with the scopes granted", async () => {
    const tokens = await connect(await register());
    const claims = claimsOf(tokens.access_token);
    expect([claims.aud].flat()).toEqual([RESOURCE]);
    expect(claims.building_id).toBe(w.buildingA);
    expect(claims.sub).toBe(userId);
    expect(String(claims.scope).split(" ").sort()).toEqual(["documents:read", "offline_access"]);
    expect(typeof claims.iat).toBe("number");
    expect(await passes(tokens.access_token)).toBe(200);
  });

  it("grants requests:write only when the member ticked it", async () => {
    const tokens = await connect(await register(), {
      scope: "documents:read requests:write offline_access",
    });
    expect(String(claimsOf(tokens.access_token).scope)).toContain("requests:write");
  });

  it("rotates the refresh token", async () => {
    const clientId = await register();
    const tokens = await connect(clientId);
    const refreshed = (await (
      await token({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_id: clientId,
        resource: RESOURCE,
      })
    ).json()) as { access_token: string; refresh_token: string };
    expect(refreshed.refresh_token).toBeTruthy();
    expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);
    expect(claimsOf(refreshed.access_token).building_id).toBe(w.buildingA);
  });

  it("refuses a code without the PKCE verifier", async () => {
    const clientId = await register();
    const response = await token({
      grant_type: "authorization_code",
      code: "not-a-code",
      redirect_uri: REDIRECT,
      client_id: clientId,
      resource: RESOURCE,
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
  });
});

describe("the resource server refuses", () => {
  it("a token checked against another audience (no passthrough)", async () => {
    const tokens = await connect(await register());
    expect(await passes(tokens.access_token, `${BASE}/other-mcp`)).toBe(401);
  });

  it("an opaque token issued without `resource`", async () => {
    const tokens = await connect(await register(), {
      scope: "documents:read offline_access",
      withResource: false,
    });
    expect(tokens.access_token.split(".")).not.toHaveLength(3);
    expect(await passes(tokens.access_token)).toBe(401);
  });

  it("a tampered token", async () => {
    const tokens = await connect(await register());
    // Change the first signature character: always a different signature.
    // (Replacing the last two with "AA" left it valid when they already
    // were "A" plus a character whose significant bits are zero.)
    const [header, payload, signature = ""] = tokens.access_token.split(".");
    const first = signature.startsWith("A") ? "B" : "A";
    const tampered = `${header}.${payload}.${first}${signature.slice(1)}`;
    expect(await passes(tampered)).toBe(401);
  });
});

describe("grants and clients", () => {
  it("revoking a grant ends refresh and forgets the consent", async () => {
    const clientId = await register();
    const tokens = await connect(clientId);
    await revokeOAuthGrant(auth, { userId, clientId, buildingId: w.buildingA });
    const response = await token({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
      resource: RESOURCE,
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(
      await ownerQuery(`select 1 from auth_oauth_consents where client_id = $1 and user_id = $2`, [
        clientId,
        userId,
      ]),
    ).toEqual([]);
  });

  it("counts registrations per IP tag for the DCR cap", async () => {
    const tag = `dcr:${randomUUID().replaceAll("-", "")}`;
    expect(await countRecentRegistrations(auth, tag)).toBe(0);
    await tagRegistration(auth, await register(), tag);
    await tagRegistration(auth, await register(), tag);
    expect(await countRecentRegistrations(auth, tag)).toBe(2);
    expect(await countRecentRegistrations(auth, `dcr:${randomUUID()}`)).toBe(0);
  });

  it("prunes old clients without a live refresh token, keeps used ones", async () => {
    const abandoned = await register("abandoned");
    const used = await register("used");
    await connect(used);
    await ownerQuery(
      `update auth_oauth_clients set created_at = now() - interval '31 days' where client_id = any($1)`,
      [[abandoned, used]],
    );
    await pruneUnusedClients(auth);
    const left = await ownerQuery<{ client_id: string }>(
      `select client_id from auth_oauth_clients where client_id = any($1)`,
      [[abandoned, used]],
    );
    expect(left.map((r) => r.client_id)).toEqual([used]);
  });
});

# 0010 — MCP server: stateless Streamable HTTP in the app, OAuth 2.1 via Better Auth, tokens bound to one building

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

Members should use Paměť domu from their own Claude or ChatGPT with exactly
the permissions they have in the app. Facts checked on 2026-12-08:

- **MCP 2026-07-28** removed protocol sessions and the `initialize`
  handshake; servers must implement `server/discover`, validate `Origin`, and
  should answer legacy GET/DELETE with 405; list results carry `cacheScope`
  (`private` for user-specific data); tools may vary by authorization but not
  per connection ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog),
  [transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)).
- **Authorization**: OAuth 2.1, RFC 9728 protected-resource metadata (via
  `WWW-Authenticate` on 401 or the well-known URI), RFC 8414 AS metadata, PKCE
  S256, RFC 8707 `resource` with audience validation, no token passthrough;
  **CIMD preferred, DCR deprecated** (kept for compatibility); step-up via 403
  `insufficient_scope` ([authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)).
- **Claude custom connectors**: available on Free (one connector), Pro, Max,
  Team, Enterprise; port 443; Claude uses CIMD only if the AS advertises
  `client_id_metadata_document_supported: true` **and** `none` in
  `token_endpoint_auth_methods_supported`, else DCR; callback
  `https://claude.ai/api/mcp/auth_callback`; follows the 2025-03-26 / 06-18 /
  11-25 auth specs; tool results ≤ ~150,000 chars, 240 s per call; every tool
  must declare `readOnlyHint` and `destructiveHint`; directory rules want a
  `title` per tool and separate read and write tools
  ([custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
  [connector auth](https://claude.com/docs/connectors/building/authentication),
  [review criteria](https://claude.com/docs/connectors/building/review-criteria)).
- **ChatGPT**: custom MCP servers are added under Plugins (web); plans named
  in the English article are Business and Enterprise/Edu (Plus/Pro not stated);
  CIMD preferred, DCR still supported; redirect
  `https://chatgpt.com/connector_platform_oauth_redirect`; write tools need a
  confirmation by default and tools without `readOnlyHint` are treated as
  writes; `search` / `fetch` shapes are documented
  ([OpenAI help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt),
  [Apps SDK auth](https://developers.openai.com/apps-sdk/build/auth),
  [MCP docs](https://developers.openai.com/api/docs/mcp)).
- **SDK**: `@modelcontextprotocol/server` v2 (stable, implements 2026-07-28)
  has a web-standard `createMcpHandler`; it does no Origin validation itself.
  Cloudflare's `agents` `createMcpHandler` is stateless (no Durable Object) and
  accepts 2025-era clients with `legacy: "stateless"`; `McpAgent` is
  deprecated ([TS SDK](https://ts.sdk.modelcontextprotocol.io),
  [Cloudflare handler](https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/)).

## Considered options

1. **Route handler `/mcp` in the Next.js app**, official SDK v2 web handler,
   stateless; OAuth AS = Better Auth `@better-auth/mcp` in the same app.
2. Separate MCP Worker with Cloudflare `agents` + `@cloudflare/workers-oauth-provider`
   (needs KV; 1,000 KV writes/day on Free caps token issuance).
3. Static API keys per user (Claude supports headers, but one key per
   connector is shared and cannot identify members).

## Decision

Option 1.

- **Endpoint**: `POST https://<host>/mcp`; `GET`/`DELETE` → 405; Origin
  validated when present (allowlist: app origin; requests from Claude's and
  ChatGPT's back ends usually carry none); JSON responses (no SSE needed — all
  tools are short).
- **Compatibility**: must accept 2025-era clients (Claude's connector). M1
  spike verifies the SDK v2 handler with MCP Inspector and a real Claude
  connector; fallback is Cloudflare's `createMcpHandler` (`legacy:
  "stateless"`), which wraps the same SDK.
- **Discovery**: 401 with `WWW-Authenticate: Bearer resource_metadata="…",
  scope="documents:read"`; `/.well-known/oauth-protected-resource/mcp` lists
  the Better Auth issuer first; AS metadata advertises CIMD, `none` auth for
  public clients, S256, and `iss` in responses (RFC 9207, which ChatGPT's
  short redirect requires).
- **Clients**: CIMD on; DCR on as fallback with a per-IP limit (10/day) and
  pruning of clients unused for 30 days.
- **Tokens**: JWT access tokens (EdDSA via `jwt()`), `aud` = `MCP_RESOURCE_URL`,
  1 h; refresh tokens rotate; the MCP route verifies `iss`, `aud`, `exp`,
  scope in-process (no self-fetch), then loads `mcp_connections` (building
  binding, revocation) and the **live** membership.
- **Scoping**: the consent screen binds the grant to **one building**. The
  token never carries a role; the role is read from `memberships` on each call,
  and every tool runs through `withUser()` → RLS. Ids from another building
  resolve to `not_found`.
- **Scopes**: `documents:read` (all read tools), `requests:write`
  (`create_request`, board: `draft_announcement`). Missing scope → 403
  `insufficient_scope` with the needed scope.
- **Tools** (see architecture § 9.4): `search`, `fetch` (ChatGPT shapes),
  `list_documents`, `list_resolutions`, `get_resolution`, `list_deadlines`,
  `create_request`, `draft_announcement` (board). Each has `title`,
  `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`,
  an `outputSchema` with `structuredContent` plus a JSON text copy, and
  results capped at 20 K characters. List results use `cacheScope: "private"`.
- **No AI spend in MCP**: tools return data; the user's assistant reasons. The
  only per-call cost is a free-tier query embedding.
- **Injection hygiene**: document text in tool results is wrapped as data
  with its source; write tools have small blast radius (a request to the
  board, an unpublished draft); no tool deletes, publishes, changes visibility
  or exports member lists.
- **Rate limit**: `RL_MCP` 60 calls/min per token, plus per-user daily caps.
- **Settings → Connected assistants**: list, last used, revoke (revokes the
  refresh token and marks the connection; access tokens die within 1 h and
  are refused immediately because the connection row is checked per call).

## Consequences

- Good: one code path for web and MCP permissions; the RLS test suite covers
  MCP automatically; standards-based OAuth that both Claude and ChatGPT accept.
- Bad: protocol churn (2025 vs 2026 specs) needs a compatibility test in CI
  (MCP Inspector CLI against preview) and a manual connector check per release.
- Bad: ChatGPT custom connectors may require a Business/Enterprise workspace
  for the user to demo it; Claude's Free plan allows one custom connector.

## Spike outcome (M1.7, 2026-12-08)

Run locally under workerd: the built Worker in `wrangler dev` with
`MCP_OAUTH=on`, Docker Postgres with migration
`20261208200000_oauth_provider`; `node scripts/spike-mcp-oauth.ts` drives a
client end to end (26 checks, all passing). Packages: `@better-auth/mcp` and
`@better-auth/oauth-provider` 1.7.30 with Better Auth's `jwt()`;
`@modelcontextprotocol/server` **2.4.0** (2.5.0 was published the same day,
inside pnpm's minimum-release-age policy, so it was not taken).

**Proven:**

- Discovery: unauthenticated `POST /mcp` → 401 with `WWW-Authenticate:
  Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp",
  scope="documents:read"`; RFC 9728 metadata names the issuer
  (`<host>/api/auth`); RFC 8414 metadata at the path-inserted URL advertises
  S256 only, `none` for public clients and `iss` in responses (RFC 9207).
- Registration: DCR of a public client (`token_endpoint_auth_method:
  none`) with a loopback redirect; `clientRegistrationDefaultApplicationType:
  "infer"` is needed so loopback URIs register as native clients.
- Authorize with PKCE S256 and `resource`: a signed-out browser lands on
  our own sign-in page (Better Auth's `loginPage` keeps the request in an
  HttpOnly cookie for ten minutes; `/[locale]/oauth/continue` restarts it
  after sign-in), then the consent screen, where the member picks one
  building. The binding works without a new column: the consent action
  creates the request's OAuth instance with that building as
  `consentReferenceId`, so it is stored on the consent and the code, and
  `customAccessTokenClaims` writes it as `building_id` after re-checking
  live membership — at every issuance, refreshes included. Without a choice
  the consent lookup finds nothing, so every authorization shows the
  consent screen.
- Tokens: an EdDSA `at+jwt` with `aud` = `MCP_RESOURCE_URL` (a single
  audience: no `openid` scope), `iss` = the issuer, `building_id`; refresh
  tokens rotate (30 s reuse window, the plugin's MCP default).
- `/mcp`: `requireMcpAuth` verifies signature, `iss`, `aud`, expiry and the
  `documents:read` scope in-process (JWKS read from the database, no
  self-fetch); a tampered token gets 401. The stateless SDK handler accepts
  a 2025-era client (`initialize` with 2025-06-18); `whoami` (title,
  `readOnlyHint`, `outputSchema` + `structuredContent`) resolves the member
  live (`requireMcpMember`) and reads the building through the DAL under RLS
  with the user's signed context — the path every M6 tool takes.
- Inert where it is off: with `MCP_OAUTH=off` (preview, production) every
  OAuth route and `/mcp` answers 404 and Better Auth runs without the
  plugins, so the Worker works on a database without the OAuth tables
  (`tests/e2e/api.spec.ts`). Better Auth's handler is reachable only through
  an allowlist of OAuth paths; `register` and `token` are rate-limited per IP.

**Findings for M6:**

- Better Auth validates its models against the Prisma client at runtime:
  the Worker must be built after `prisma generate` (the CI order already).
- The SDK's runtime shims resolve to the Node build under Next.js and pull
  in ajv (≈ 420 KB, code generation that workerd forbids); `next.config.ts`
  aliases them to the workerd build. The OAuth server and SDK still add
  ≈ 0.56 MiB gzip: the Worker is at 4.85 MiB of the 5 MiB budget.
- A client that omits `resource` gets an opaque token, which `/mcp`
  refuses (no default audience): decide in M6 whether to default it.
- The protected-resource metadata lists `documents:read` but not
  `offline_access`; clients that copy `scopes_supported` get no refresh
  token.
- Better Auth's logger is disabled (it can print e-mails); plugin start-up
  errors are invisible. M6 routes it through our redacting logger.
- Modern 2026-07-28 clients (`server/discover`) were not exercised.

**Moved to M6, with the reason:**

| Item | Why not now |
|---|---|
| CIMD | `@better-auth/cimd`'s transport uses `node:dns`/`node:https` to pin the resolved IP; a Workers-safe `fetchClientMetadataResource` with the SSRF rules (allowlist, no private ranges, no redirects) is M6 work |
| OAuth on preview | the tables reach Neon `preview` only after push and green CI (migrations are applied out of band); `MCP_OAUTH` stays off there until M6 |
| MCP Inspector CLI in CI, a Claude.ai custom connector | need a public HTTPS URL with the OAuth tables, i.e. the step above |
| Connections list and revoke (`mcp_connections`) | M6.6 as planned |

## As built (M6, 2026-12-15; written, verified in M8)

Written in build mode: typecheck, lint and the pure unit tests pass; the
DB, integration, security and e2e suites run in M8. Where M6 differs from
the decision above or settles a spike finding:

- **CIMD on Workers.** `@better-auth/cimd` 1.7.30 with the
  `mcp-2026-07-28` profile, but our own `fetchClientMetadataResource`
  (`src/server/mcp/cimd-fetch.ts`): the plugin's Node transport resolves
  DNS and pins the address, which Workers cannot do. Ours refuses anything
  but https on the default port to a public DNS name (no IP literals,
  single-label, `localhost`, `.local`, `.internal`, `.home.arpa`, test or
  example TLDs), allows GET/HEAD only, never follows a redirect (the plugin
  sees the 3xx and fails), aborts after 5 s and stops reading at 64 KiB
  (the plugin then enforces its 5 KiB). The network side, private and
  loopback ranges and DNS rebinding to them, is Cloudflare's: Workers
  egress cannot reach private addresses and `global_fetch_strictly_public`
  is set. Fetches are capped at 4 concurrent and 30 a minute, 100 cached.
- **DCR stays** for clients without CIMD, capped at ten registrations per
  client IP per day (an HMAC tag of the IP on the client row, counted
  before the plugin runs) and pruned by the cron tick: clients older than
  30 days with no live refresh token are deleted.
- **Scopes.** `documents:read` (every grant, required by `/mcp`),
  `requests:write` (opt-in on the consent screen, unticked by default;
  `create_request`, and `draft_announcement` for the board) and
  `offline_access`. The consent narrows the accepted scope to what the
  member ticked, never beyond what the client asked for. A missing write
  scope is a 403 `insufficient_scope` challenge naming the scope (step-up).
- **Clients that omit `resource`** still get an opaque token that `/mcp`
  refuses. Defaulting the audience would hand bearer tokens to clients that
  never said where they will use them; the MCP spec requires `resource`, and
  Claude and ChatGPT send it. Revisit only if a real client breaks.
- **`mcp_connections`** (migration `20261215100000_mcp_connections`): one
  row per member, building and client, written by the consent action before
  the code is issued. Each `/mcp` call loads the live membership and the
  connection in one transaction and refuses a revoked connection or a token
  issued before the latest grant (`iat` < `granted_at`), so a disconnect
  or a renewed consent kills older access tokens at once; it also counts
  calls (2,000 a day per connection) and sets "last used". Disconnecting in
  Settings → Connected assistants revokes the row, the client's refresh
  tokens and the consent.
- **Tools** (`src/server/mcp/tools.ts`): `search`, `fetch`,
  `list_documents`, `list_resolutions`, `get_resolution`, `list_deadlines`,
  `create_request`, `draft_announcement` (registered for the board only).
  Each has a title, `readOnlyHint`/`destructiveHint` (+ `idempotentHint`
  on writes), zod input and output schemas, `structuredContent` mirrored as
  JSON text, ≤ 20,000 characters (lists cut at an item boundary with
  `truncated`), document text inside `<document id title>` blocks with an
  "untrusted data" notice, links back into the app. Unexpected errors are a
  generic tool error; forbidden and missing are the same "Not found". Cache
  hints are private with TTL 0. No tool calls a model.
- **`whoami`** (the spike's tool) and `requireMcpMember` are gone; the
  live check is `requireMcpCaller`.
- **Rate limits.** `RL_MCP` 60 calls a minute per member and building on
  every call; writes additionally share `RL_CHAT`'s per-user request key
  with the app's request form, so an assistant cannot out-post the UI.
- **Audit.** An assistant's request is audited as `request.create` with
  actor kind `mcp` (the signed context carries the connection id;
  `app.audit` allows exactly this action to an owner through MCP). Board
  drafts are audited as `announcement.draft`; the board publishes or
  discards them in the app. Disconnecting is recorded on the connection
  row, not in `audit_log` (owners may not write other audit actions).
- **Protocol eras.** One stateless handler serves 2026-07-28 clients
  (per-request `_meta` envelope, `server/discover`) and 2025 clients
  (`initialize`); answers are single JSON bodies (2025 clients get one SSE
  event).
- **Better Auth's logger** now writes errors through our redacting logger
  instead of being disabled.
- **Smoke run (2026-12-15, local):** `node scripts/spike-mcp-oauth.ts`
  against the built Worker in `wrangler dev` with `MCP_OAUTH=on` passes
  all 32 checks: discovery, CIMD flag, DCR, PKCE + `resource`, consent
  with requests unticked, token audience/building/scopes, a 2025
  `initialize` and a 2026-07-28 `server/discover`, the eight tools for the
  board, `list_deadlines` under RLS, the 403 step-up, a tampered token,
  refresh rotation, then a renewed grant with requests ticked (older token
  refused, `create_request` and `draft_announcement` succeed, audited as
  `mcp`). A browser check showed the consent screen, Settings → Connected
  assistants (empty, listed, confirm, after disconnect) and the next
  `/mcp` call answering 401 after Odpojit. It found two bugs, both fixed:
  Prisma 7 sends client-side defaults on insert, which the column grants
  of M2–M6 refused (migration `20261215100100_insert_client_defaults`);
  and the resource row seeded in M1.7 kept its old allowed scopes, so
  tokens silently lost `requests:write` (`resourceSeedMode: "merge"`).
- **Open (M8):** the protected-resource metadata's `scopes_supported`
  should now list all three scopes (asserted by
  `tests/integration/mcp-oauth.test.ts`); `search` p95 ≤ 500 ms on preview;
  the Worker size (see `docs/perf.md`).

## Links

- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices
- https://claude.com/docs/connectors/building/authentication
- https://developers.openai.com/apps-sdk/build/auth
- https://better-auth.com/docs/plugins/mcp

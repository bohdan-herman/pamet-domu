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

## Links

- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices
- https://claude.com/docs/connectors/building/authentication
- https://developers.openai.com/apps-sdk/build/auth
- https://better-auth.com/docs/plugins/mcp

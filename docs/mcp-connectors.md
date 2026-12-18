# Connecting Claude and ChatGPT — runbook (M6.8)

How a member connects her own assistant to Paměť domu through the MCP server
(ADR 0010), and the manual steps that switch it on in preview. The code is
in `src/server/mcp/*`, `src/features/mcp/*` and `src/server/auth/*`; the
server answers 404 everywhere until `MCP_OAUTH` is `on`.

## 1. Switch MCP on in preview (once)

Order matters: the Worker with `MCP_OAUTH=on` needs the OAuth and M6 tables.

1. Merge `feat/build` into `main` with green CI (M8). CI never migrates Neon.
2. Apply the migrations to the Neon `preview` branch as its owner
   (`20261208200000_oauth_provider`, `20261215100000_mcp_connections`,
   `20261215100100_insert_client_defaults` and everything before them):
   `pnpm db:owner preview pnpm db:migrate`, then `pnpm db:owner preview pnpm db:drift`
   (must print no difference).
3. In `wrangler.jsonc`, `env.preview.vars`: `"MCP_OAUTH": "on"`. Check that
   `BETTER_AUTH_URL` is the preview origin and `MCP_RESOURCE_URL` is
   `<origin>/mcp` exactly (the token audience; no trailing slash).
4. `pnpm deploy:preview`, then from a laptop:
   `node scripts/spike-mcp-oauth.ts https://<preview-host>` — the full
   client journey (discovery, DCR, PKCE, consent, token, both protocol eras,
   tools, step-up, refresh). It creates a throwaway `@test.invalid` account
   and a building; Turnstile must be `off` on preview for its sign-up.

## 2. Turn on the CI contract check

The `mcp-contract` job in `.github/workflows/ci.yml` runs after the preview
deploy and is skipped until all three exist:

- repository variable `MCP_OAUTH_PREVIEW` = `on`;
- secrets `MCP_CI_EMAIL` and `MCP_CI_PASSWORD`: a dedicated preview account
  (not a person's) that is a member of **exactly one** building, so the
  consent screen preselects it. Create it in the preview app by hand.

It checks the unauthenticated surface (401 challenge, both metadata
documents, 405 on GET), gets a token through the real flow
(`scripts/mcp-ci-token.ts`, headless Chromium), and runs the MCP Inspector
CLI 2.19.0 in the 2025 (`legacy`) and 2026-07-28 (`modern`) eras.

## 3. Claude (claude.ai, custom connector)

1. claude.ai → Settings → Connectors → **Add custom connector**.
2. Name: `Paměť domu`; URL: `https://<preview-host>/mcp`. Leave the OAuth
   client fields empty: Claude identifies itself with its client ID
   metadata document (CIMD) or registers itself (DCR).
3. **Connect** → our sign-in page → the consent screen: it names Claude by
   its address, asks for one building, and offers "create requests in your
   name" unticked. Allow.
4. In a chat, enable the connector and ask:
   - "Co musíme v domě udělat v příštích 90 dnech?" → `list_deadlines`
     (roadmap acceptance);
   - "Co říkají stanovy o fondu oprav?" → `search`, then `fetch`;
   - as an owner, a question only the board's documents answer → nothing
     from them (the T8 canary must never appear).
5. Settings → Connected assistants in the app shows the connection with
   "last used"; **Odpojit** ends it, and the next tool call in Claude fails
   with an authorization error.

The Free plan allows one custom connector.

## 4. ChatGPT (if the plan allows)

ChatGPT custom connectors (developer mode / apps) may need a Business or
Enterprise workspace. If available: Settings → Connectors → create, URL
`https://<preview-host>/mcp`, authentication OAuth; the rest as for Claude.
`search` and `fetch` follow the shape ChatGPT's connectors expect.

## 5. The README GIF

Record 15–25 s on the demo building (seeded, no personal data): add the
connector, the consent screen with the building choice, one answer from
`list_deadlines` with its links back into the app. Store it under
`docs/media/` and reference it from the README (M8).

## Troubleshooting

| Symptom | Cause |
|---|---|
| 404 on `/mcp` or `/.well-known/oauth-*` | `MCP_OAUTH` is not `on` in that environment |
| 401 `invalid_token` right after connecting | the client omitted `resource` and got an opaque token (refused by design, ADR 0010), or `MCP_RESOURCE_URL` differs from the URL the client used |
| 401 "access revoked" | the connection was disconnected in Settings, the member left the building, or the grant was renewed (older tokens die) |
| 403 `insufficient_scope` on `create_request` | the member left "create requests" unticked; the client may re-ask (step-up) |
| 429 on `/api/auth/oauth2/register` | ten registrations per IP per day (DCR cap); CIMD clients do not register |
| 429 on `/mcp` | `RL_MCP` (60 calls a minute per member and building) or 2,000 calls a day per connection |

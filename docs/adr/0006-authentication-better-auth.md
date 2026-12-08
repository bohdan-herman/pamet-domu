# 0006 — Authentication: self-hosted Better Auth in our Worker

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

We need web sessions for members, invites without e-mail, and an **OAuth 2.1
authorization server** so Claude and ChatGPT can connect to the MCP server with
per-user, per-building tokens (ADR 0010). Supabase Auth is out (author's decision).
Constraints: Workers CPU (ADR 0002), no e-mail provider yet, portability.

Facts checked on 2026-12-08:

- **Better Auth 1.7** runs on Cloudflare Workers (`nodejs_compat`; use
  `cf-connecting-ip`; no module-scope `pg` pool, "even through Hyperdrive").
  The Prisma adapter supports Prisma 7, not 8
  ([Cloudflare guide](https://better-auth.com/docs/guides/cloudflare),
  [Prisma adapter](https://better-auth.com/docs/adapters/prisma)).
- `oidcProvider` was removed in 1.7; **`@better-auth/mcp`** *is* the OAuth
  provider for MCP (do not also register `oauthProvider()`), needs `jwt()`,
  targets the MCP 2026-07-28 profile; the OAuth provider implements RFC 8414
  metadata, RFC 9728 protected-resource metadata, PKCE S256 only, optional DCR
  (RFC 7591, off by default in `mcp()`), and CIMD via `@better-auth/cimd`
  ([MCP plugin](https://better-auth.com/docs/plugins/mcp),
  [OAuth provider](https://better-auth.com/docs/plugins/oauth-provider)).
- **Neon Auth** is managed Better Auth (1.7.12), free up to 60,000 MAU per
  project, branches with the database, includes an OAuth Provider plugin with
  MCP support (CIMD on by default, DCR off). Limits: you cannot add your own
  plugins; **scopes and token lifetimes cannot be configured**; 100 clients per
  branch; the `@neon/oauth` SDK is beta; the roadmap page does not list the
  OAuth Provider; front end and back end on separate deployments are not
  supported ([Neon Auth](https://neon.com/docs/auth/about),
  [OAuth provider](https://neon.com/docs/auth/guides/plugins/oauth-provider)).

## Considered options

1. **Self-hosted Better Auth** in the same Worker, Prisma adapter, tables in
   our database (`auth_*`), connection role `auth_svc`.
2. **Neon Auth** (managed Better Auth).
3. Auth.js / Lucia-style hand-rolled sessions + a separate OAuth server
   (`@cloudflare/workers-oauth-provider`, needs KV; Free KV allows 1,000
   writes/day).
4. A SaaS IdP (Clerk, WorkOS, Auth0).

## Decision

Option 1.

- Sign-in methods (MVP): **email + password** (Turnstile on sign-up and after
  failed sign-ins; `RL_AUTH` rate limit), **invite codes** (QR on the
  noticeboard — no e-mail needed), **demo personas** (server-created sessions
  in a private demo copy). Passkeys are a stretch goal. Password reset and
  e-mail verification wait for an e-mail provider (decision for the user).
- Sessions: Better Auth cookie sessions (`HttpOnly`, `Secure`, `SameSite=Lax`).
- MCP: `@better-auth/mcp` + `jwt()` + `@better-auth/cimd`; DCR enabled as a
  fallback (Claude falls back to DCR when CIMD is not advertised correctly;
  ChatGPT still supports DCR), with per-IP rate limits and pruning of unused
  clients after 30 days. Scopes: `documents:read`, `requests:write`. Access
  token: JWT, `aud` = `MCP_RESOURCE_URL`, 1 hour; refresh tokens rotate.
- Consent screen is ours: it shows the client, asks the member to choose **one
  building**, lists scopes in plain Czech/English, and records an
  `mcp_connections` row (revocable in settings).
- IDs: configure Better Auth to generate UUIDs so `auth_users.id` matches the
  `@db.Uuid` columns (verify the exact option in M1).
- Hashing on Workers Free: see ADR 0002 (PBKDF2 via WebCrypto or passkeys).

## Consequences

- Good: full control of scopes, consent, token lifetime and audience — the
  core of the MCP story; tables live next to `memberships`; the whole thing
  runs offline against Docker Postgres; portable to AWS.
- Good: the retrieval connection cannot read auth tables (separate role).
- Bad: we own the auth configuration and its upgrades; plugin APIs moved in
  1.7 and may move again.
- Bad: no e-mail flows in the MVP (documented non-goal).

## Fallback

Neon Auth (option 2) if CPU on Free or Better Auth on Workers becomes a
blocker: hashing and e-mail move to Neon's service; we accept fixed scopes and
enforce scope-like rules in our MCP layer. Switching requires re-pointing
`memberships.user_id` to `neon_auth` users (migration).

## Links

- https://better-auth.com/docs/guides/cloudflare
- https://better-auth.com/docs/plugins/mcp
- https://better-auth.com/docs/plugins/oauth-provider
- https://neon.com/docs/auth/about
- https://neon.com/docs/auth/guides/plugins/oauth-provider
- https://developers.cloudflare.com/turnstile/plans/

## As built — M1 (2026-12-08)

- `better-auth` 1.7.30 through `better-auth/minimal` (no Kysely) and the
  Prisma adapter over its own `auth_svc` client, one instance per request.
  `advanced.database.generateId: "uuid"` lets Postgres generate the ids
  (verified). Password hashing is the library default, scrypt N=16384 r=16
  via `node:crypto` (workerd export condition); its CPU on Workers is
  measured on preview after the M1 deploy.
- Sessions: database-backed, no cookie cache, cookie prefix `pd`, HttpOnly,
  SameSite=Lax, Secure on https; 30 days, refreshed daily.
- Better Auth's HTTP routes are **not mounted** in M1. Sign-up, sign-in and
  sign-out are server actions that validate with zod, rate-limit and check
  Turnstile before calling `auth.api`, so there is no second, unguarded
  door. `/api/auth/*` arrives with the OAuth server (M1.7 spike / M6) behind
  an allowlist.
- Turnstile: always on sign-up; on sign-in once an account had three
  attempts in a minute (`RL_SIGNIN`, keyed by a hash of the e-mail);
  `RL_AUTH` caps every auth form per IP at 10/min. `TURNSTILE_MODE=off`
  only on preview until the real widget exists.
- Sign-up asks for a name, because the board's member list needs one.
- Invites: the QR link is `/invite#CODE`; the fragment never reaches the
  server, the page moves the code into an HttpOnly cookie for the sign-up
  round trip, so no code is ever in a path, query string or log.

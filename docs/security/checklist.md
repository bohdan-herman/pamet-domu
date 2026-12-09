# Paměť domu — security checklist (OWASP ASVS 5.0, level 2)

Maps each requirement area to the code or test that satisfies it. Status:
**done** (code + test), **partial**, **planned** (milestone). Owned by the
engineer; the threat model ([`threat-model.md`](threat-model.md)) says *why*,
this file says *where*. Updated at the end of every milestone.

Last update: M2 (2026-12-09, build mode). Status **written** = code and
tests exist but the tests run only in M8 (verification).

## V1 Encoding and sanitisation / V2 Validation

| Requirement | Status | Where |
|---|---|---|
| Validate every input at the boundary | done | zod: every server action (`src/features/*/schemas.ts`, `actions.ts`), `src/server/platform/env.ts` (bindings, fail closed), `src/server/queue/messages.ts`, admin route bodies, session user (`src/server/auth/session.ts`), redirect targets (`SafeNext`) |
| Parameterised queries only | done | Prisma tagged `$queryRaw`/`$executeRaw`; ESLint `no-restricted-properties` bans `$queryRawUnsafe`/`$executeRawUnsafe` (`eslint.config.mjs`) |
| Output encoding | done | React escaping; no `dangerouslySetInnerHTML` anywhere |

## V3 Web frontend security

| Requirement | Status | Where |
|---|---|---|
| CSP with per-request nonces, `strict-dynamic`, no `unsafe-inline`/`unsafe-eval` | done | `src/server/platform/security-headers.ts`, applied in `src/server/platform/edge.ts` (worker.ts); `tests/unit/platform/security-headers.test.ts`, `tests/e2e/security-headers.spec.ts` (every script carries the nonce; no CSP violations in the browser) |
| `frame-ancestors 'none'`, `X-Frame-Options: DENY` | done | same |
| HSTS (2 years, subdomains) on HTTPS | done | same; asserted against the deployed preview |
| `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` | done | same |
| CSRF: server actions' Origin check + `SameSite=Lax`; JSON route handlers check `Origin` and `Content-Type` | done | all M1 mutations are server actions (Next.js Origin check) with a `SameSite=Lax` session cookie (`tests/e2e/auth.spec.ts`); `rejectCrossSiteJson()` ready for cookie-authenticated JSON handlers (none yet) |

## V4 API

| Requirement | Status | Where |
|---|---|---|
| One error shape, no internals or stack traces to clients | done | `errorResponse()` in `src/server/platform/http.ts`; unhandled errors become a generic 500 in `edge.ts` (`tests/unit/platform/edge.test.ts`) |
| Operator endpoints hidden and authenticated | done | `rejectUnlessAdmin()`: constant-time bearer check, 404 when the token is missing or wrong, disabled where `ADMIN_JOBS_TOKEN` is unset (production); `tests/unit/platform/http.test.ts`, `tests/e2e/api.spec.ts` |

## V6/V7 Authentication and sessions

| Requirement | Status | Where |
|---|---|---|
| Cookie sessions validated against the database on every request; `HttpOnly`, `SameSite=Lax`, `Secure` on https | done | `src/server/auth/better-auth.ts` (no cookie cache), `session.ts`; `tests/integration/better-auth.test.ts`, `tests/e2e/auth.spec.ts` |
| Sign-out invalidates the session server-side | done | `signOut` action → session row deleted; e2e replays the old cookie and is refused |
| Password policy 10–128 characters, no composition rules; scrypt hashing | done | `PASSWORD_MIN/MAX_LENGTH`, Better Auth scrypt (N=16384, r=16); ≈ 0.2 s CPU per hash on preview Workers (`docs/perf.md`) |
| Generic authentication errors (no account enumeration on sign-in) | done | wrong password and unknown e-mail give the same error (`tests/integration/better-auth.test.ts`); sign-up enumeration accepted, capped by `RL_AUTH` + Turnstile (threat model § 7) |
| Anti-automation: Turnstile on sign-up and after repeated sign-ins; rate limits per IP and per account | done | `verifyTurnstile()` (unit tests with a fake siteverify, e2e with Cloudflare's test keys), `RL_AUTH` 10/min/IP, `RL_SIGNIN` 3/min/account; preview runs Turnstile `off` until the widget exists (manual task) |
| Better Auth HTTP routes not exposed | done | sign-up, sign-in and sign-out only through server actions; `/api/auth/*` reaches Better Auth only for an allowlist of OAuth paths and only with `MCP_OAUTH=on` (`src/features/mcp/oauth-routes.ts`); off on preview and production, asserted by `tests/e2e/api.spec.ts` |
| OAuth 2.1 for MCP (spike, ADR 0010): PKCE S256 only, `resource`-bound JWT access tokens (`aud` = MCP URL, `iss`, expiry, scope checked in-process), refresh rotation, consent bound to one building and re-checked against live membership at every issuance, `/mcp` resolves the member live per call; DCR and token endpoints rate-limited per IP | spike (local) | `src/server/auth/better-auth.ts` (`createOAuthServerAuth`), `src/features/mcp/*`, `requireMcpMember` (`tests/unit/auth/guards.test.ts`), `scripts/spike-mcp-oauth.ts`; production use and CIMD's SSRF rules in M6 |
| Invite codes: 60-bit random, stored as SHA-256, expiry ≤ 30 days, ≤ 5 uses, revocable, rate-limited, never in a URL path or log | done | `src/lib/invite-code.ts`, `app.redeem_invite` / `app.invite_preview`, `src/features/members/invite-cookie.ts`; `tests/db/buildings.test.ts`, `tests/unit/lib/invite-code.test.ts`, e2e |

## V8 Authorisation

| Requirement | Status | Where |
|---|---|---|
| Runtime role without `BYPASSRLS`, owns nothing, no access to the context key | done | migration `20261208134701_platform_foundation`; `tests/db/catalog.test.ts` |
| Signed per-transaction context; forged, spliced, expired and key-less contexts fail loudly | done | `app.current_context()`; `src/server/db/context.ts`; `tests/db/context.test.ts` |
| Context never leaks between pooled transactions (T4) | done | `tests/integration/context-isolation.test.ts` (Docker, reused connections); `pnpm check:context-isolation` on preview (Neon pooler and Hyperdrive) — results in `docs/perf.md` |
| Hyperdrive query cache disabled (T12) | done | `pnpm check:hyperdrive` (CI production deploy gate); verified on the spike config |
| RLS enabled and forced on every table; policy matrix over every table, operation and actor (T1–T3) | done | migrations `20261208150100_identity`, `20261208150200_buildings_and_members`, `20261208200000_oauth_provider` (OAuth tables: `auth_svc` only); `tests/db/policy-matrix.ts`, `tests/db/catalog.test.ts`, `tests/db/buildings.test.ts` |
| Application guards on every page and action; forbidden answers `not_found` | done | `src/server/auth/guards.ts`, `pages.ts`; `tests/integration/members.test.ts` (forged viewer gets nothing), `tests/e2e/members.spec.ts` (404 for every URL of another building) |
| Updates cannot move rows across tenants | done | column-level `UPDATE` grants and composite `(building_id, …)` foreign keys; `tests/db/buildings.test.ts` |
| Revocation takes effect on the next request (T10, web) | done | membership loaded live per request + RLS helpers count active memberships only; integration and e2e tests |
| Prisma only in the data layer | done | ESLint `no-restricted-imports` (`eslint.config.mjs`) |

## V11 Cryptography

| Requirement | Status | Where |
|---|---|---|
| HMAC-SHA-256 via WebCrypto, pgcrypto-compatible | done | `src/server/platform/crypto.ts` (RFC 4231 vector in `tests/unit/platform/crypto.test.ts`) |
| Random secrets ≥ 256 bits; constant-time comparison | done | secrets generated with `openssl rand -hex 32`; `timingSafeEqual()` |
| Context-key rotation | done | `setContextKey()` keeps the previous key; `tests/db/context.test.ts` |

## V13 Configuration / V14 Data protection

| Requirement | Status | Where |
|---|---|---|
| Secrets only in `.dev.vars`, `.env.owner`, `wrangler secret`, GitHub secrets | done | `.gitignore`; gitleaks in CI |
| Owner credentials never reach the Worker | done | owner URLs in `.env.owner` (never loaded by Next.js or OpenNext); `scripts/check-bundle-env.ts` fails the build if any `.env` value is embedded |
| Configuration validated, fails closed | done | `parseEnv()` names invalid keys only; health answers 503 (`tests/unit/platform/env.test.ts`) |
| Logs without personal data, tokens or document text | done | `src/server/platform/logger.ts` (denylist + scrubbing); request log without query strings; Workers Logs `redact_query_string` (`tests/unit/config/wrangler.test.ts`) |

## V15 Secure coding and dependencies

| Requirement | Status | Where |
|---|---|---|
| Lockfile, exact pins, `pnpm audit --audit-level high` in CI | done | `pnpm-lock.yaml`, `.github/workflows/ci.yml`; `effect` override for GHSA-7589-6fvf-x4pw |
| pnpm supply-chain policy (minimum release age, build-script allowlist) | done | `pnpm-workspace.yaml`; kept in M1.7 by pinning `@modelcontextprotocol/server` 2.4.0 instead of excluding the same-day 2.5.0 |
| Dependabot, CodeQL, actions pinned to SHAs | done | `.github/dependabot.yml`, `.github/workflows/codeql.yml` |
| Server-only modules cannot reach client bundles | done | `import "server-only"` enforced by a local ESLint rule for `src/server/**` |

## V16 Logging and error handling

| Requirement | Status | Where |
|---|---|---|
| Structured JSON logs with `requestId` per request; support code shown on the error page | done | `edge.ts` (request id overwritten, never trusted from the client), `src/app/[locale]/error.tsx` (digest) |
| Audit log for security events | done | append-only `audit_log` (no update/delete grant): building creation, units added, invite create/revoke/redeem, role change, removal; ids and enums only (`src/server/dal/audit.ts`, `app.audit`) |

## M2 — documents, uploads, ingestion, AI (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| Document rows and their pages and chunks readable only per the visibility predicate; children cannot be laxer than their document (TB1 I, TB2 T) | written | migration `20261209100000_documents_and_ingestion` (RLS forced, copy/propagate triggers); `tests/db/documents.test.ts`, `tests/db/policy-matrix.ts` (six new tables) |
| Forbidden and missing documents look the same (404) on the page, the file stream and the status endpoint (T6) | written | `getDocumentDetail`, `getDocumentFile`, `getIngestStatus` (RLS + building in the route); `tests/integration/documents.test.ts` (forged viewer), `tests/e2e/documents.spec.ts` (owner by URL) |
| Uploads: 20 MiB / 200 pages, PDF only by magic bytes, declared size and hash checked server-side, random id keys, private bucket, short-lived presigned PUT bound to key and content type, rate-limited (TB3) | written | `src/features/documents/actions.ts` (`RL_UPLOAD`), `src/server/storage/{keys,r2}.ts`, `src/lib/pdf-file.ts`, text step in `src/server/ingest/pipeline.ts`; `tests/unit/storage/r2.test.ts`, `tests/unit/lib/pdf-file.test.ts`, `tests/unit/documents/schemas.test.ts`, integration checksum test |
| Downloads only through the Worker: `private, no-store`, `nosniff`, fixed file name, `attachment` on `?download=1` | written | `src/app/api/b/[buildingId]/documents/[documentId]/file/route.ts` |
| Local upload route: same-origin only (Origin check), board only, size before reading the body | written | `…/upload/route.ts` (`rejectCrossSite`, `content-length`), worker mode only |
| CSP `connect-src` names exactly the bucket's S3 origin; `worker-src 'self'` for pdf.js | written | `contentSecurityPolicy()`, `uploadOriginOf()`; `tests/unit/platform/security-headers.test.ts` |
| Internal dispatch endpoints unreachable from outside | written | `edge.ts` (404 for `/api/internal/*`), HMAC token (`src/server/platform/internal.ts`); `tests/unit/platform/internal.test.ts` |
| LLM01: documents passed as data in delimited blocks, closing tags defused, injection heuristic flags `suspicious_content`, no side effects from model output, zod on every model answer, refusal and `max_tokens` handled | written | `src/server/ai/{structured,prompts/*}.ts`, `src/server/ingest/injection.ts`; `tests/unit/ai/classify.test.ts`, `tests/unit/ingest/injection.test.ts` |
| LLM10 / TB4 D: per-call budget reservation, idempotent, atomic across global / building / user counters; stale reservations released by a job | written | `app.reserve_ai_budget`, `app.settle_ai_call`, `app.release_stale_ai_reservations`; `tests/db/documents.test.ts` |
| TB4 S/I: Claude only through an authenticated AI Gateway with payload logging off; key and gateway token are secrets; logs carry ids, counts and codes, never document text | written | `src/server/ai/client.ts`, `src/server/platform/env.ts` (`claudeConfig`), logger fields in `pipeline.ts` |
| Audit log: upload, visibility change, publish / unpublish, retry | written | `src/server/dal/audit.ts`, `src/server/dal/documents.ts` |


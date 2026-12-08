# Paměť domu — security checklist (OWASP ASVS 5.0, level 2)

Maps each requirement area to the code or test that satisfies it. Status:
**done** (code + test), **partial**, **planned** (milestone). Owned by the
engineer; the threat model ([`threat-model.md`](threat-model.md)) says *why*,
this file says *where*. Updated at the end of every milestone.

Last update: M0 (2026-12-08).

## V1 Encoding and sanitisation / V2 Validation

| Requirement | Status | Where |
|---|---|---|
| Validate every input at the boundary | partial | zod: `src/server/platform/env.ts` (bindings), `src/server/queue/messages.ts` (queue), admin route bodies; forms and actions from M1 |
| Parameterised queries only | done | Prisma tagged `$queryRaw`/`$executeRaw`; ESLint `no-restricted-properties` bans `$queryRawUnsafe`/`$executeRawUnsafe` (`eslint.config.mjs`) |
| Output encoding | done | React escaping; no `dangerouslySetInnerHTML` anywhere |

## V3 Web frontend security

| Requirement | Status | Where |
|---|---|---|
| CSP with per-request nonces, `strict-dynamic`, no `unsafe-inline`/`unsafe-eval` | done | `src/server/platform/security-headers.ts`, applied in `src/server/platform/edge.ts` (worker.ts); `tests/unit/platform/security-headers.test.ts`, `tests/e2e/security-headers.spec.ts` (every script carries the nonce; no CSP violations in the browser) |
| `frame-ancestors 'none'`, `X-Frame-Options: DENY` | done | same |
| HSTS (2 years, subdomains) on HTTPS | done | same; asserted against the deployed preview |
| `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` | done | same |
| CSRF: server actions' Origin check + `SameSite=Lax`; JSON route handlers check `Origin` and `Content-Type` | partial | `rejectCrossSiteJson()` in `src/server/platform/http.ts` + tests; used by every cookie-authenticated JSON handler from M1 (none exist in M0) |

## V4 API

| Requirement | Status | Where |
|---|---|---|
| One error shape, no internals or stack traces to clients | done | `errorResponse()` in `src/server/platform/http.ts`; unhandled errors become a generic 500 in `edge.ts` (`tests/unit/platform/edge.test.ts`) |
| Operator endpoints hidden and authenticated | done | `rejectUnlessAdmin()`: constant-time bearer check, 404 when the token is missing or wrong, disabled where `ADMIN_JOBS_TOKEN` is unset (production); `tests/unit/platform/http.test.ts`, `tests/e2e/api.spec.ts` |

## V6/V7 Authentication and sessions

| Requirement | Status | Where |
|---|---|---|
| Better Auth cookie sessions, Turnstile, rate limits | planned | M1.4 |

## V8 Authorisation

| Requirement | Status | Where |
|---|---|---|
| Runtime role without `BYPASSRLS`, owns nothing, no access to the context key | done | migration `20261208134701_platform_foundation`; `tests/db/catalog.test.ts` |
| Signed per-transaction context; forged, spliced, expired and key-less contexts fail loudly | done | `app.current_context()`; `src/server/db/context.ts`; `tests/db/context.test.ts` |
| Context never leaks between pooled transactions (T4) | done | `tests/integration/context-isolation.test.ts` (Docker, reused connections); `pnpm check:context-isolation` on preview (Neon pooler and Hyperdrive) — results in `docs/perf.md` |
| Hyperdrive query cache disabled (T12) | done | `pnpm check:hyperdrive` (CI production deploy gate); verified on the spike config |
| RLS on every table, policy matrix (T1–T3) | planned | M1.1–M1.3 |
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
| pnpm supply-chain policy (minimum release age, build-script allowlist) | done | `pnpm-workspace.yaml` |
| Dependabot, CodeQL, actions pinned to SHAs | done | `.github/dependabot.yml`, `.github/workflows/codeql.yml` |
| Server-only modules cannot reach client bundles | done | `import "server-only"` enforced by a local ESLint rule for `src/server/**` |

## V16 Logging and error handling

| Requirement | Status | Where |
|---|---|---|
| Structured JSON logs with `requestId` per request; support code shown on the error page | done | `edge.ts` (request id overwritten, never trusted from the client), `src/app/[locale]/error.tsx` (digest) |
| Audit log for security events | planned | M1.1 (`audit_log`) |

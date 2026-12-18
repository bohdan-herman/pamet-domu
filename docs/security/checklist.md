# Paměť domu — security checklist (OWASP ASVS 5.0, level 2)

Maps each requirement area to the code or test that satisfies it. Status:
**done** (code + test), **partial**, **planned** (milestone). Owned by the
engineer; the threat model ([`threat-model.md`](threat-model.md)) says *why*,
this file says *where*. Updated at the end of every milestone.

Last update: M8 fix pass (2026-12-17). Status **written** = code and
tests exist and run green locally (M8 verification); what only a deployed
preview can show is re-checked with the preview deploy.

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
| CSRF: server actions' Origin check + `SameSite=Lax`; JSON route handlers check `Origin` and `Content-Type` | done | all M1 mutations are server actions (Next.js Origin check) with a `SameSite=Lax` session cookie (`tests/e2e/auth.spec.ts`); `rejectCrossSiteJson()` on the cookie-authenticated JSON handlers (`POST /api/chat`, `POST /api/b/:building/requests/:id/draft`) |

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
| OAuth 2.1 for MCP (ADR 0010): PKCE S256 only, `resource`-bound JWT access tokens (`aud` = MCP URL, `iss`, expiry, scope checked in-process), refresh rotation, consent bound to one building and re-checked against live membership at every issuance; DCR and token endpoints rate-limited per IP | written | `src/server/auth/better-auth.ts` (`createOAuthServerAuth`), `src/features/mcp/*`; `tests/integration/mcp-oauth.test.ts`, `scripts/spike-mcp-oauth.ts`; M6 rows below |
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

## M8 — fixes from the security review ([`review-m8.md`](review-m8.md))

| Requirement | Status | Where |
|---|---|---|
| An idempotency key never buys a second model call: a reservation is reused only by the same user, building and purpose while still `reserved`; interactive calls never reuse one; keys are namespaced per purpose and user (C1, H1, LLM10) | done | `app_private.reserve_ai_budget` (migration `20261217100100_ai_reservation_ownership`), `reservationKey` (`src/server/dal/ai-calls.ts`); `tests/security/budget-replay.test.ts`, `tests/db/documents.test.ts` |
| Demo copies spend from their own pool (`demo_month`, ¼ of the global month; a copy month 1/10 of a building's) and process uploads offline; building creation is rate-limited and capped at five a day (M1) | done | migrations `20261217100000`, `20261217100100`, `20261217100300`; `src/server/ingest/pipeline.ts` (`offlineDeps`), `src/features/buildings/actions.ts`; `tests/db/documents.test.ts`, `tests/integration/{documents,members}.test.ts` |
| A demo start never destroys a copy younger than 30 minutes; at the cap it answers `demo_full` (M2, AC14) | done | `app.clone_demo_building` (migration `20261217100200`), `src/server/demo/start.ts`; `tests/integration/demo.test.ts`, `tests/unit/demo/start.test.ts` |
| Columns the database owns (timestamps, counters, revocation and suspicion flags) get the database's values whatever the runtime role sends; the MCP call counter is a definer function (M3) | done | trigger `server_owned_defaults`, `app.count_mcp_call` (migration `20261217100400_db_owned_columns`); `tests/db/server-owned.test.ts` |
| Every job function answers only its own named job (L9) | done | `app_private.require_job(name)` (migrations `20261217100200`, `20261217100500`); `tests/db/documents.test.ts`, `tests/db/registers.test.ts`, `tests/integration/demo.test.ts` |
| A batch item's actor is the member who queued it (L8) | done | `batch_items_board` policy (migration `20261217100400`); `tests/db/server-owned.test.ts` |
| A rejected upload's object is deleted at once (L1); the presigned PUT bound to the declared SHA-256 | partial | `confirmUploadAction` (`src/features/documents/actions.ts`); the checksum binding needs real R2 and a CORS change — deferred to the preview step (`review-m8.md` § Fix pass) |
| Reply citations only from the request's own building (L2) | done | `verifiedSources` (`src/server/dal/requests.ts`); `tests/integration/inbox.test.ts` |
| MCP list results delimit document text as `<document>` like fetch (L3, LLM01) | done | `quoteSnippet` (`src/server/mcp/results.ts`); `tests/security/canary-mcp.test.ts` |
| Answer links only to pages of the current building — never auth or OAuth routes (L4, LLM05) | done | `isBuildingPath` (`src/lib/markdown.ts`); `tests/unit/lib/markdown.test.ts`, `tests/security/injection.test.ts` |
| Nobody signs up under the demo's reserved domain; the remote seed refuses template users with credentials (L5) | done | `SignUpInput` (`src/features/auth/schemas.ts`), `scripts/seed-demo.ts`; `tests/unit/auth/schemas.test.ts` |
| Turnstile tokens carry our action and hostname on deployed origins (L6) | done | `src/server/platform/turnstile.ts`; `tests/unit/platform/turnstile.test.ts` |
| Every account capped at three sign-in attempts a minute whatever the Turnstile mode (L7); lockout after N failures | partial | `signIn` (`src/features/auth/actions.ts`); `tests/unit/auth/sign-in.test.ts`; lockout deferred (`review-m8.md`) |
| A draft searches only what its recipient may open unless the board opts in; a hidden source is marked and warned about before sending (design review B-2) | done | `recipientAudience`, `Audience` (`src/server/dal/{drafts,retrieval}.ts`); `tests/security/{canary-draft,unit-letters}.test.ts` |
| A draft never draws on another unit's unit-only documents, not even with the board's opt-in, which adds board-only documents only (design re-check N-5, T9) | done | `Audience.boardDocuments` (`src/server/dal/retrieval.ts`), `src/server/dal/drafts.ts`; canary in `tests/security/unit-letters.test.ts` |
| A stopped, disconnected or runtime-killed call is charged: an aborted draft settles at its estimate, the SSE pump runs under `after()`, and the stale-reservation job settles at the reservation, never $0 (re-check N1, LLM10) | done | `src/server/inbox/draft-reply.ts`, `src/server/platform/sse.ts`, `app.release_stale_ai_reservations` (migration `20261217300400_ai_budget_pools`); `tests/security/budget-replay.test.ts`, `tests/db/documents.test.ts` |
| One account cannot exhaust the global month: every building not vouched for (`buildings.ai_trusted`, owner-set only) spends from a shared `open_month` pool of ¼ of the global month; the pool is freed even when a copy is purged mid-call (re-check N2, N8) | done | `app_private.ai_pool`, `reserve_ai_budget`, `settle_ai_call` (migrations `20261217300300`, `20261217300400`); `tests/db/documents.test.ts` |
| The five-a-day building cap holds under concurrency (re-check N3, QA-13) | done | advisory lock in `app.create_building` (migration `20261217300000_create_building_lock`); `tests/qa/building-cap.test.ts` |
| The template's pending ingest steps are listed under the reclaim job, and only the release job settles a call from job context (re-check N4, N11) | done | `pendingTemplateSteps` (`src/server/dal/demo.ts`), `settle_ai_call` (migration `20261217300400`); `tests/integration/demo.test.ts`, `tests/db/documents.test.ts` |
| Search input never acts as a LIKE pattern and a forged cursor never reaches Postgres out of range (QA-11, QA-15) | done | `likeWords` (`src/server/dal/search.ts`), `CursorSchema` (`src/server/dal/documents.ts`); `tests/unit/documents/drive-search.test.ts`, `tests/qa/{search,cursor}-rerun.test.ts` |

## M7 — demo copies and scheduled jobs (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| Demo start flood (AC14): Turnstile (own `demo` action) + `RL_DEMO` per IP before any write; at most `DEMO_MAX_ACTIVE_COPIES` copies, the oldest recycled inside the clone under an advisory lock; R2 objects shared with the template, never copied | written | `src/app/api/demo/start/route.ts`, `app.clone_demo_building` (migration `20261215200000_demo_copies`); `tests/integration/demo.test.ts` (cap and purge) |
| Demo uploads private to the visitor (AC13): every copy is its own building under RLS; no member of the template or another copy reaches it; copies and their own R2 prefix deleted after 24 h | written | migration `20261215200000_demo_copies`, `src/server/demo/purge.ts`, `deletePrefix` (refuses anything but `b/<uuid>/`); `tests/integration/demo.test.ts`, `tests/unit/demo/purge.test.ts`, `tests/unit/storage/r2.test.ts` |
| Expired copies refused before the purge runs: `requireMember` throws `DemoExpiredError` (`not_found` for actions, the "demo expired" page for pages) | written | `src/server/auth/guards.ts`, `pages.ts`; `tests/unit/auth/guards.test.ts` |
| Persona sessions without passwords: persona users have no credential account; the only way in is a server-only Better Auth endpoint (not on the HTTP router) called after the caller's own authorisation; the switch is allowed only to a persona of the same copy, towards one of its personas; the previous session is deleted | written | `src/server/auth/demo-session.ts`, `src/features/demo/actions.ts`; e2e `tests/e2e/demo.spec.ts` |
| Job functions (TB2 E): clone, purge, retention and template reads are `security definer` with `search_path = ''`, executable by app_user only, and refuse anything but a signed job context; retention never below 90 days; `demo_copies` has forced RLS, members read their own row, nobody writes through the table | written | migration `20261215200000_demo_copies`; `tests/db/policy-matrix.ts` (`demo_copies`), `tests/db/catalog.test.ts`, `tests/integration/demo.test.ts` |
| Operator routes: `/api/admin/jobs` and `/api/admin/demo/template` answer 404 without the bearer `ADMIN_JOBS_TOKEN` and are rate-limited (`RL_ADMIN`) | written | `rejectUnlessAdmin` in `src/server/platform/http.ts`; smoke-tested locally (404 without token) |
| Turnstile test keys never deployed: the env schema refuses them on an https origin with Turnstile enforced; preview/production vars carry none; `build:worker` fails when one appears in the build output | written | `src/server/platform/env.ts`, `tests/unit/platform/env.test.ts`, `tests/unit/config/wrangler.test.ts`, `scripts/check-bundle-env.ts` |
| No document text, questions or persona e-mails in logs: the demo logs building ids and counts only | written | `src/server/demo/*.ts`, `src/server/jobs/run.ts` |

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

## M5 — inbox, drafted replies, announcements (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| New tables (`request_reads`, `announcements`): `building_id`, RLS enabled and forced, policies in the same migration; only the board updates a request; read state is private to its reader and only on requests the reader can see | written | migration `20261214200000_inbox`; policy matrix, `tests/db/inbox.test.ts` |
| Owners never see other owners' requests, messages or read state (AC4); an owner cannot reply into another's request, sign as the board or mark her message as an AI draft | written | `requests_*`, `request_messages_insert`, `request_reads_*` policies, `src/server/dal/requests.ts`; `tests/db/inbox.test.ts`, `tests/integration/inbox.test.ts` |
| Author names and units come from the database (snapshot triggers), never from the client | written | `author_snapshot` triggers; `tests/db/inbox.test.ts` ("names come from profiles") |
| Canary T7 / LLM01 indirect: the owner's text reaches the model only inside a delimited `<request>` block with angle brackets defused, the injection heuristic flags it, the draft makes no writes, owners cannot start one, no passages ⇒ no model call | written | `src/server/ai/prompts/draft-reply.v1.ts`, `src/server/inbox/draft-reply.ts`, `src/app/api/b/[buildingId]/requests/[requestId]/draft/route.ts`; `tests/security/canary-draft.test.ts`, `tests/unit/inbox/draft.test.ts` |
| LLM06 (excessive agency): a draft is never stored or sent by the model; the board edits it, an unedited draft needs an explicit confirmation, and the reply records `ai_drafted` / `ai_edited` (a draft without edit or confirmation is rejected by zod) | written | `src/features/inbox/{schemas,actions}.ts`, `reply-composer.tsx`; `tests/integration/inbox.test.ts`, `tests/e2e/inbox.spec.ts` |
| Citations in a sent reply are re-verified on the server (chunk visible to the board, quote inside the chunk, page in range); a board-only source is warned about before sending and shown to the owner as "neveřejný zdroj" without title or quote | written | `src/server/dal/requests.ts` (`replyToRequest`, `getRequestThread`), `src/lib/inbox.ts` (`storedReply`); `tests/integration/inbox.test.ts`, `tests/security/canary-draft.test.ts`, `tests/unit/lib/inbox.test.ts` |
| LLM10: drafts reserve the board member's daily budget (`draft_reply`) and share `RL_CHAT`; new requests are rate-limited per user and idempotent | written | `src/server/dal/drafts.ts`, the draft route, `src/features/{ask,inbox}/actions.ts` |
| Escalation from Ask stores the question read under RLS, never the conversation or model text; the answer link is opt-in and opens only for the author | written | `createRequest` (`fromQuestion`), `src/features/ask/components/escalation-dialog.tsx`; `tests/integration/requests.test.ts` |
| Deadline assignees must be active board members (RLS); assign, postpone and publish are audited | written | `obligations_update` policy, `src/server/dal/{registers,announcements,audit}.ts`; `tests/db/inbox.test.ts`, `tests/integration/inbox.test.ts` |
| Logs carry ids, counts and codes; never the request text, the draft or the reply | written | `src/server/inbox/draft-reply.ts`, the draft route |

## M4 — extraction, registers, deadlines, review (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| New tables (`extracted_fields`, `resolutions`, `contracts`, `inspections`, `obligations`, `batch_items`): `building_id`, RLS enabled and forced, policies in the same migration, column-level update grants | written | migration `20261214100000_extraction_and_registers`; policy matrix (six tables), `tests/db/registers.test.ts` |
| Register rows follow their document's audience (trigger on insert, propagation on change); owners see only confirmed rows; contracts and extracted fields are board-only; owner deadlines disappear with a deleted or board-only document (AC5, TB1 I) | written | `copy_document_visibility`, `propagate_document_visibility`, `obligations_select`; `tests/db/registers.test.ts`, `tests/integration/extraction.test.ts` |
| A review is signed only by the acting board member (no forged `reviewed_by_id`, no reviewed insert) | written | `extracted_fields_{insert,update}` policies; `tests/db/registers.test.ts` |
| Review actions: zod → `requireBoard` → DAL under `withUser`; forbidden ⇒ `not_found`; edits parsed per field kind on the server; every action audited (`review.*`, `resolution.*`, `obligation.*`) | written | `src/features/review/actions.ts`, `src/features/deadlines/actions.ts`, `src/server/dal/{review,registers}.ts`, `src/lib/field-value.ts`; `tests/unit/lib/field-value.test.ts`, `tests/integration/extraction.test.ts` |
| LLM05 / LLM09: extraction output is untrusted: `stop_reason` first, zod family schemas, every value checked against its quote in code; a citation confirms a value only if the code finds it in the cited text; bulk confirm takes only deterministic matches; nothing reaches owners before a board member confirms | written | `src/server/ai/{extract,recheck}.ts`, `src/server/ai/verify/`, `src/server/ingest/extraction-steps.ts`, `src/server/registers/derive.ts`; `tests/unit/{verify,ai,registers}/*`, `tests/unit/verify/gold.test.ts` |
| LLM01 in extraction: the document is data inside `<document>` with its closing tag defused; the recheck value is JSON-encoded; extraction has no tools and no side effects beyond pending fields | written | `src/server/ai/prompts/{extract,recheck}.v1.ts`; `tests/unit/ai/recheck.test.ts` |
| Citations and `output_config.format` never in one request (CLAUDE.md rule 8); no transaction open across a model call (rule 9); every call through the ledger with model ids from env (rule 7) | written | `src/server/ai/{extract,recheck}.ts`, `src/server/dal/extraction.ts`; `tests/unit/ai/extract.test.ts` |
| Supersession is a board decision, never automatic; "yes" only labels the old passages, it deletes nothing | written | `src/server/dal/review.ts` (`decideSupersession`); `tests/integration/extraction.test.ts` |
| Logs carry ids, counts and codes; never document text, quotes or values | written | `src/server/ingest/extraction-steps.ts`, `src/server/ingest/batch.ts` |

## M3 — retrieval, chat, "Ask the board" (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| Retrieval returns only passages the asker may see: one statement under `withUser`, RLS on `chunks`, no application-side filtering to forget (TB6 I, LLM08, AC1) | written | `src/server/dal/retrieval.ts`; `tests/db/retrieval.test.ts` (each role), `tests/db/retrieval-property.test.ts` (T11, 1,000 random cases) |
| Canary: board-only text never reaches an owner's answer, sources, quotes or stored messages, even when the model repeats every passage it gets (T5, AC2) | written | `src/server/chat/{stream,passages}.ts`; `tests/security/canary-chat.test.ts` |
| Unit letters stay with their unit through retrieval, chat, the drive, page excerpts and stored conversations (T9) | written | `tests/security/unit-letters.test.ts` |
| Conversations, messages and requests: owner-only rows under forced RLS; another member's conversation is `not_found` | written | migration `20261209200000_ask_and_requests`; `tests/db/conversations.test.ts`, policy matrix (four tables), `tests/integration/chat.test.ts` |
| Citations verified server-side: only markers that point into the retrieved set become citations; forged markers, sources and offsets are dropped; a source the reader loses is flagged `citations_revoked` and its quote and title hidden (LLM05, AC7) | written | `src/server/chat/citations.ts`, visibility trigger in `20261209200000_ask_and_requests`, `getConversation`; `tests/unit/chat/citations.test.ts`, `tests/security/injection.test.ts`, `tests/integration/chat.test.ts` |
| Model output rendered without HTML, images or foreign links; links only to the current building's pages (LLM05, AC6, M8 L4) | written | `src/lib/markdown.ts`, `src/features/ask/components/markdown-view.tsx`; `tests/unit/lib/markdown.test.ts` (exfiltration payloads), `tests/security/injection.test.ts` |
| LLM01 in chat: passages only as `search_result` blocks, versioned system prompt treats them as data, no tools, no side effects from an answer; "Ask the board" sends the user's question, never the conversation or model text | written | `src/server/ai/prompts/chat.v1.ts`, `src/server/chat/assemble.ts`, `src/features/ask/actions.ts`; `tests/unit/chat/assemble.test.ts`, `tests/integration/requests.test.ts`; injection eval v1 (`tests/evals/injection.eval.ts`, live run pending) |
| Refusal and failure: server-side fallback beta, a final refusal drops the partial answer, a failed call releases its reservation | written | `src/server/ai/chat-model.ts`, `src/server/chat/stream.ts`; `tests/integration/chat.test.ts` |
| LLM10: `RL_CHAT` 10 per minute per user; budget reserved before the call (user day, building month, global month) and settled after; no passages ⇒ no model call, no charge | written | `src/app/api/chat/route.ts`, `app.try_reserve_ai_budget`; `tests/integration/chat.test.ts` |
| `POST /api/chat`: same origin and JSON only, 16 KiB body cap, zod, live membership, idempotency key per user | written | `src/app/api/chat/route.ts`, `src/features/ask/schemas.ts`, migration `20261209200200_question_idempotency_per_user` |
| Logs carry ids, counts and codes; never the question, the answer or passages | written | `src/server/chat/stream.ts`; `tests/integration/chat.test.ts` ("never logs the question or the answer") |

## M6 — MCP server and OAuth for assistants (written, unverified until M8)

| Requirement | Status | Where |
|---|---|---|
| New tables and columns (`mcp_connections`, `announcements.status`): `building_id`, RLS enabled and forced, policies in the same migration; a member sees and changes only her own connections; drafts visible to the board only, published announcements immutable | written | migration `20261215100000_mcp_connections`; `tests/db/mcp.test.ts`, `tests/db/policy-matrix.ts` |
| Token audience = `MCP_RESOURCE_URL`; tokens for another audience, opaque tokens (no `resource`) and tampered tokens refused — no token passthrough (TB5 S, AC11) | written | `src/server/mcp/handler.ts` (`requireMcpAuth`, zod claims); `tests/integration/mcp-oauth.test.ts`, `tests/unit/mcp/handler.test.ts` |
| Live authorisation per call: membership and connection loaded in one transaction; removed members, disconnected assistants and tokens older than a renewed grant refused on the next call (T10, AC10) | written | `requireMcpCaller` (`src/server/auth/guards.ts`), `loadMcpCaller` (`src/server/dal/mcp-connections.ts`); `tests/security/canary-mcp.test.ts`, `tests/unit/auth/guards.test.ts` |
| A connection is bound to one building; ids of another building are "not found"; an owner's assistant never receives board-only text (T8, LLM06) | written | tools run as the member under RLS (`src/server/mcp/tools.ts`); `tests/security/canary-mcp.test.ts` |
| Least privilege: read scope on every grant, write scope opt-in on the consent screen and never beyond what the client asked; missing write scope is a 403 step-up challenge; board-only tool registered for the board only | written | `src/features/mcp/{scopes,actions}.ts`, `requireScopes` in `tools.ts`; `tests/unit/mcp/{scopes,handler}.test.ts`, `tests/integration/mcp-oauth.test.ts` |
| CIMD fetch SSRF rules: https to public DNS names on the default port only, GET/HEAD, no redirects, 5 s and 64 KiB caps, concurrency and per-minute caps; private ranges blocked by Workers egress (`global_fetch_strictly_public`) | written | `src/server/mcp/cimd-fetch.ts`, `cimd()` options in `better-auth.ts`; `tests/unit/mcp/cimd-fetch.test.ts` |
| DCR abuse (AC9): ten registrations per IP per day (HMAC tag of the IP, no raw IP stored), unused clients pruned after 30 days | written | `src/features/mcp/oauth-routes.ts`, `src/server/auth/oauth-grants.ts`, cron in `src/app/api/internal/jobs/route.ts`; `tests/integration/mcp-oauth.test.ts` |
| DNS rebinding: Origin allowlist on `/mcp` (assistant origins and our own hosts); GET and DELETE answer 405 | written | `allowedOrigins()` in `handler.ts`, `src/app/mcp/route.ts`; `tests/unit/mcp/handler.test.ts` |
| Resource exhaustion (TB5 D): `RL_MCP` per member and building, 2,000 calls a day per connection, 64 KiB request bodies, results ≤ 20,000 characters; writes also share the app's per-user request limit | written | `handler.ts`, `src/server/mcp/results.ts`; `tests/unit/mcp/{handler,results}.test.ts` |
| LLM01 indirect: document text handed to the assistant inside delimited `<document>` blocks with an "untrusted data" notice, closing tags defused; no tool calls a model | written | `quoteDocument()` in `results.ts`; `tests/unit/mcp/results.test.ts` |
| Writes through an assistant are the member's own, audited with actor kind `mcp`; board announcements from an assistant are drafts that only a board member can publish | written | `createRequest` (`src/server/dal/requests.ts`), `app.audit` in the M6 migration, `src/server/dal/announcements.ts`; `tests/security/canary-mcp.test.ts`, `tests/db/mcp.test.ts` |
| Column-level INSERT grants include the columns Prisma fills from client-side defaults (timestamps, counters, trigger-overwritten snapshots) — nothing else; their values are the database's (M8, M3) | written | migrations `20261215100100_insert_client_defaults`, `20261217100400_db_owned_columns`; `tests/db/inbox.test.ts` (snapshot overwrite), `tests/db/server-owned.test.ts` |
| Errors: unexpected tool errors are generic; forbidden and missing look the same; Better Auth errors logged through the redacting logger | written | `guard()` in `tools.ts`; `better-auth.ts` (`logger`) |
| Revocation from the app: Settings → Connected assistants revokes the connection, the client's refresh tokens and the consent at once | written | `disconnectAction` (`src/features/mcp/actions.ts`), `revokeOAuthGrant` (`src/server/auth/oauth-grants.ts`); `tests/integration/mcp-oauth.test.ts` |
| Contract against the deployed preview (MCP Inspector, both protocol eras) | planned | `mcp-contract` job in `.github/workflows/ci.yml`, gated until MCP is on in preview ([`docs/mcp-connectors.md`](../mcp-connectors.md)) |

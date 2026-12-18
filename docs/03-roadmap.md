# Paměť domu — roadmap

> Stage: ARCHITECT · Date: 2026-12-08. Milestones are vertical slices, riskiest
> first, each sized for one engineer session. Task ids (`M3.2`) are referenced
> by the [threat model](security/threat-model.md) and by tests. A milestone is
> done when every box is ticked, its tests pass in CI, its performance checks
> pass, and the threat-model items it closes are re-read.
>
> Decisions confirmed at the architecture gate (2026-12-08): **D1** Workers
> Paid for the account, **D2** R2 EU jurisdiction, **D3** model routing
> (extraction on Sonnet only if the M4 eval holds); **D4** e-mail provider —
> later. Tasks that depend on them are marked *(D1)* etc.

> **Build mode (user decision 2026-12-09): M2–M7 are written back to back on `feat/build`; per milestone only typecheck + lint; tests are written with the code but run, together with one design review, the security pass, CI and Neon migrations, in M8 (verification).**

## Definition of done (every milestone)

- Typecheck, lint, unit, DB and e2e tests green in CI; no skipped tests.
- New tables have RLS enabled + forced and an entry in the policy matrix.
- UI: Czech and English strings, keyboard-complete, designed empty / loading /
  error states (from `docs/design/**` once it exists).
- No secrets, personal data or document text in logs.
- Docs updated (architecture, ADR, CLAUDE.md commands) when reality differs.
- Commit history in small, honest commits.

---

## M0 — Walking skeleton and platform spikes

**Goal:** a deployed Hello World on a Cloudflare preview that already uses the
real stack (OpenNext, custom worker entry, Prisma 7 + `pg`, Neon), CI, and the
three spikes that could invalidate the architecture.

- [x] **M0.1** Repo tooling: pnpm, TypeScript strict, ESLint (incl.
  `no-restricted-imports`: Prisma only in `src/server/dal`, `server-only`
  guard; ban `$queryRawUnsafe`), Prettier, Vitest, Playwright, lint-staged;
  `.gitignore` for `.env*`, `.dev.vars`, `src/generated`.
- [x] **M0.2** Next.js 16 + React 19 + Tailwind 4 + next-intl (`/cs`, `/en`,
  root redirect by `Accept-Language`); empty `src/styles/tokens.css` hook for
  the design-director.
- [x] **M0.3** `@opennextjs/cloudflare`, `open-next.config.ts`, `worker.ts`
  (fetch + `queue` + `scheduled` stubs), `wrangler.jsonc` from the draft,
  placement hint `aws:eu-central-1`.
- [x] **M0.4** Prisma `^7` pinned, `prisma.config.ts`, `@prisma/adapter-pg`,
  client per request; Docker `pgvector/pgvector:pg17`; `withUser()` /
  `withJob()` skeleton in `src/server/db/rls.ts`.
- [x] **M0.5** **Spike — RLS context through the pool:** interactive
  `$transaction` with `set_config('app.ctx', …, true)` over Neon pooled URL
  and over Hyperdrive; 200 parallel requests for two users never see each
  other's context; Hyperdrive caching disabled and asserted (T4, T12).
- [x] **M0.6** **Spike — queue beside OpenNext:** produce and consume a
  message in the same Worker; DLQ wired. Fallback decided if it fails
  (separate jobs Worker, ADR 0001).
- [ ] **M0.7** GitHub Actions: lint, typecheck, unit, DB tests (Postgres
  service), build, size-limit, `pnpm audit`, gitleaks, Dependabot; deploy job
  for preview with a scoped Cloudflare token; production environment protected.
  *(Workflows done; open until CI is green on GitHub, the user has added the
  scoped token and secrets, and the `production` environment requires review.)*
- [x] **M0.8** Deploy to preview; `/api/health` with DB ping; security headers
  (CSP with nonces, HSTS, `frame-ancestors 'none'`, `nosniff`,
  `Referrer-Policy`); same-origin check for JSON route handlers.
- [x] **M0.9** **Measure CPU** per route (SSR page, health, a dummy 20-page
  `unpdf` parse in the consumer) from Workers observability → size
  `limits.cpu_ms` (**D1**: Workers Paid).
- [x] **M0.10** `src/server/platform/env.ts` (zod-validated bindings and
  vars), JSON logger with `requestId`, `userHash`, timings, and a PII denylist.

**Acceptance:** preview URL serves `/cs` and `/en`; `/api/health` returns
`db: up`; CI green on a PR; spike results written into ADR 0001/0003.

*As built (2026-12-08):* both spikes passed (ADR 0001, 0003); numbers in
[`perf.md`](perf.md). Pulled forward from M1 because the health check and the
spike need them: the foundation migration (extensions, roles, schemas,
`app.current_context()`), `db:bootstrap-roles`, `db:set-context-key` and the
database half of T3. Not in M0 on purpose: Base UI (ADR 0012, installed with
its first use in M1).
**Tests:** unit (env validation, logger redaction); integration (T4, T12);
smoke e2e (home renders).
**Closes threats:** TB1-CSRF/XSS headers (M0.8), TB2 context bleed and cache
(M0.5), TB7 secrets and supply chain (M0.1, M0.7).
**Performance checks:** baseline Lighthouse on `/cs` (LCP ≤ 2.5 s mobile);
CPU per route recorded.

---

## M1 — Identity, buildings and the RLS foundation (signature, part 1)

**Goal:** people can sign up, create a building, invite owners to units and
change roles — with every table already under forced RLS and the signed
context, proven by the policy matrix.

- [x] **M1.1** Migrations: ~~extensions~~, `cs_simple`, ~~roles `app_user` /
  `auth_svc` (NOLOGIN), schemas `app` / `app_private`~~ (done in M0), core tables (`auth_*`,
  `profiles`, `buildings`, `units`, `memberships`, `unit_owners`, `invites`,
  `audit_log`), RLS enabled + forced, policies, grants, `updated_at` and
  last-board-member triggers, profile-on-signup trigger; scripts
  `db:bootstrap-roles`, `db:set-context-key`.
- [x] **M1.2** Signed context: HMAC signing in the Worker, `app.current_context()`,
  `withUser` / `withJob` in every DAL function; forgery and expiry tests (T3).
- [x] **M1.3** Policy-matrix harness (T1) generated from a declarative table;
  catalog checks (T2: forced RLS everywhere, `app_user` owns nothing, no
  `BYPASSRLS`; owner role bypasses RLS for definer functions).
- [x] **M1.4** Better Auth on `auth_svc`: email + password, UUID ids, cookie
  sessions; Turnstile on sign-up and after failed sign-ins; `RL_AUTH`. Password
  hashing per **D1** (scrypt on Paid; WebCrypto PBKDF2 fallback on Free).
- [x] **M1.5** Buildings, units (bulk add with shares), members list, invites
  with one-time codes and QR, redeem flow (`app.redeem_invite`), role change,
  revoke; audit entries for each.
- [x] **M1.6** `getViewer()` + guards (`requireMember`, `requireBoard`); one
  error shape; `not_found` for forbidden.
- [x] **M1.7** **Spike (≤ 2 h) — MCP OAuth:** Better Auth `@better-auth/mcp` +
  `jwt()`; a client completes OAuth and calls a stub `whoami` tool through
  the SDK v2 handler; note any 2025-spec gaps. *Done locally under workerd
  (2026-12-08, `scripts/spike-mcp-oauth.ts`, ADR 0010 "Spike outcome"):
  discovery, DCR, PKCE S256 + `resource`, sign-in and consent with a
  building, `aud` = MCP URL, `/mcp` through the DAL/RLS path. Moved to M6
  with the reason: CIMD (needs a Workers-safe metadata fetch), running it
  on preview (the OAuth tables reach Neon only after CI; `MCP_OAUTH` stays
  off there), MCP Inspector and a Claude.ai connector (need that public
  URL).*
- [x] **M1.8** Revocation (T10, web): revoked member's next request sees nothing.

**Acceptance:** US-01, US-02, US-03; a second user cannot see the first
user's building by any URL; policy matrix covers 100 % of tables.
**Tests:** DB (T1–T3), integration (T4 rerun, T10), unit (signing, guards,
invite code format), e2e (sign up → create building → invite → redeem on a
second browser → role change).
**Closes threats:** TB1 S (credential stuffing, invite guessing), TB1 E, TB2
S/I/E (forgery, auth tables, owner bypass), AC12, AC16.
**Performance checks:** a members page server render ≤ 300 ms p95 on preview;
`withUser` overhead measured (one round trip).

*As built (2026-12-08):* migrations `20261208150000_cs_simple_text_search`,
`20261208150100_identity`, `20261208150200_buildings_and_members`; policy
matrix over all 12 tables × 4 operations × 9 actors (`tests/db`), catalog
checks (T2), integration tests for Better Auth, the data layer and
revocation (T10), e2e for the whole US-01–03 journey on desktop and phone.
Deviations: the invite link is `/invite#CODE` (fragment + HttpOnly cookie)
instead of `/invite/[code]`, so codes never reach a path or a log; sign-up
asks for a name (the member list needs one); Better Auth's HTTP routes are
not mounted (server actions call `auth.api`; only the allowlisted OAuth
routes exist, behind `MCP_OAUTH`). Turnstile is enforced locally and in
production; preview runs `TURNSTILE_MODE=off` until the user creates the
widget. The M1 design review (`docs/design/reviews/M1.md`) is fixed:
account menu and sign-in from the public site, invite copy that works for
any building name, print sheet, phone invite list, pending states, toasts.
Preview checks (2026-12-09, [`perf.md`](perf.md)): scrypt sign-in ≈ 0.2 s
CPU — fine; **members render p95 ≈ 0.9–1.5 s against the 300 ms target —
not met**, carried as an open item into M2 (each Neon pooler connection
costs ≈ 0.1 s; candidates: Hyperdrive on preview, fewer transactions per
page). `withUser()`
costs three statements (`BEGIN`, `set_config`, `COMMIT`), not one: 0.5 ms
locally, ≈ 3–6 ms expected at Frankfurt placement ([`perf.md`](perf.md)).

---

## M2 — Document drive and ingestion pipeline

**Goal:** the board uploads PDFs with a visibility, watches them get read,
classified, chunked and embedded; members browse only what they may see.

- [x] **M2.1** Tables + RLS: `documents`, `document_pages`, `chunks`,
  `ingest_steps`; visibility copy/propagate triggers; generated `tsv`; partial
  and unique indexes. — *verified locally in M8*
- [x] **M2.2** R2: bucket CORS; presigned PUT via `aws4fetch` (one key, one
  content type, 10 min); `confirmUpload` (size, `%PDF-`); keys without
  personal data; `RL_UPLOAD`; limits 20 MB / 200 pages. — *verified locally in M8*
- [x] **M2.3** Queue consumer: step state machine, idempotent claims in
  `ingest_steps`, retries, DLQ, reclaim of stuck steps; server-side SHA-256. — *verified locally in M8*
- [x] **M2.4** Text layer: `unpdf` per page *(D1)*; AI transcription fallback
  with `claude-haiku-5-5` *(D3)* behind a flag; per-step time budget. — *verified locally in M8*
- [x] **M2.5** AI client via AI Gateway (authenticated, payload logging off),
  `ai_calls` ledger, `app.reserve_ai_budget` / `app.settle_ai_call`, refusal
  handling; classification step with structured output. — *verified locally in M8*
- [x] **M2.6** Structure-aware chunking; embeddings with Workers AI `bge-m3`
  into `halfvec(1024)`; deterministic fake embedder for tests. — *verified locally in M8*
- [x] **M2.7** Injection heuristic at ingestion → `suspicious_content` flag
  (shown in review later). — *verified locally in M8*
- [x] **M2.8** Drive UI: list (filters, keyset pagination), upload dialog with
  visibility, publish toggle, status polling, retry, empty states; file route
  with RLS + Range; pdf.js viewer (lazy) with page jump. — *verified locally in M8*
- [ ] **M2.9** Seed corpus v1: `seed-corpus/bible.md`, 10 synthetic documents
  + official legal texts, HTML → PDF render script with watermark,
  `manifest.json`; `pnpm db:seed`. — *written except the official legal texts (downloading them needs the user's OK)*
- [x] **M2.10** Canary tests for drive, file stream, status endpoint (T6). — *verified locally in M8*

**Acceptance:** US-04, US-05, US-06; a 10-page text PDF reaches `review` p95
≤ 90 s on preview; duplicate upload detected; owner cannot list, open or
stream a board-only document.
**Tests:** unit (chunker, key builder, magic bytes), DB (policies for new
tables, trigger propagation), integration (consumer idempotency: deliver the
same message twice), e2e (upload → status → publish → owner sees it), T6.
**Closes threats:** TB1 I (IDOR), TB2 T (child visibility), TB3 all, TB4 S/I/D
(gateway, logs, budget), AC3, AC8, AC15, AC5 (flag).
**Performance checks:** `/documents` JS ≤ 170 KB gzip; viewer chunk lazy;
list p95 ≤ 300 ms at 500 documents; carried over from M1: the members page
≤ 300 ms p95 on preview (measured 0.9–1.5 s, `perf.md`).

**As built (M2, written 2026-12-09, verified locally in M8 on 2026-12-17).** Migrations
`20261209100000_documents_and_ingestion` (the six tables, triggers, RLS,
`app.stale_ingest_steps`, `app.reserve_ai_budget`, `app.settle_ai_call`,
`app.release_stale_ai_reservations`), `20261209100100_documents_insert_id`
(the app chooses a document's id, so the R2 key exists before the row) and
`20261209100200_documents_created_at_ms` (millisecond `created_at`, so the
drive's keyset cursor is exact) — local Docker only. Queue and cron work is
dispatched by `worker.ts` as internal POSTs to `/api/internal/{ingest,jobs}`
(HMAC token, 404 from outside), so Prisma, unpdf and the Claude SDK stay out
of the Worker's entry code. Routes carry the building:
`/api/b/:building/documents/:id/{file,status,upload}`. Uploads are presigned
PUTs on preview/production and a Worker route locally (Miniflare has no S3
endpoint). Claude is off until its secrets exist (`CLAUDE_MODE`):
classification falls back to rules, scanned pages fail with
`no_text_layer`. The "Vytěžení" stage shows done until M4. Not built: the
desktop split view (the document opens as its own page), page thumbnails in
the viewer, and keyboard shortcuts (`u`, `j`/`k`); text search over chunks
comes with M3. Members page (M1 carry-over): the guard now loads the
membership and the building summary in one transaction instead of three
(`findMemberContext`), to be re-measured on preview in M8. Tests written,
not yet run: unit (chunker, keys, magic
bytes, injection, embeddings, Range, stages, schemas, env, costs, rules),
DB (`tests/db/documents.test.ts`, policy matrix for the six tables),
integration (`tests/integration/documents.test.ts`: pipeline with fakes,
redelivery, duplicates, checksum, paging, forged viewer), e2e
(`tests/e2e/documents.spec.ts`, desktop + phone, T6 by URL).

---

## M3 — Permission-aware retrieval and streaming chat (signature, part 2)

**Goal:** an owner asks in Czech, gets a streamed answer cited only from
passages they may see; the guarantee is proven by the canary suite.

- [x] **M3.1** Hybrid retrieval SQL in the DAL (exact vector scan + FTS + RRF,
  superseded weighting, relevance floor); `EXPLAIN ANALYZE` snapshot test. — *verified locally in M8*
- [x] **M3.2** `POST /api/chat` (SSE): Viewer → `RL_CHAT` → budget reserve →
  embed → tx1 retrieval → Claude stream with `search_result` blocks and
  citations → tx2 persist → settle; `not_found` without a model call;
  idempotency key. — *verified locally in M8*
- [x] **M3.3** Citation mapping (chunk → document, page, offsets) → chips →
  viewer highlight; `citations_revoked` handling. — *verified locally in M8*
- [x] **M3.4** Restricted Markdown renderer (no HTML, no images, same-origin
  links only) with unit tests incl. exfiltration payloads. — *verified locally in M8*
- [x] **M3.5** System prompt v1 (versioned), not-legal-advice line, language
  following, superseded labelling; refusal handling with the fallback beta. — *verified locally in M8*
- [x] **M3.6** Permission lens panel (board + demo): retrieved passages with
  visibility labels. — *verified locally in M8*
- [x] **M3.7** Budget meter (own daily allowance) and usage page (own; board:
  building month). — *verified locally in M8*
- [ ] **M3.8** Security: canary chat suite (T5), unit letters (T9), property
  test (T11); injection eval v1 (15 prompts, live, manual budget ≤ $1). — *suites
  pass and the free stub run holds 15/15 (M8, `docs/evals.md`); the live run
  needs the user's approval*
- [ ] **M3.9** Retrieval eval (recall@8, MRR vs FTS-only) and QA eval v1 (60
  owner questions) — live, manual budget ≤ $5; results in `docs/evals.md`. —
  *harness and datasets written (stub / replay / live modes); the free runs
  (fake embeddings, stub model) are in `docs/evals.md` (M8); the live run
  needs the user's approval*
- [x] **M3.10** "Ask the board" creates a minimal `requests` row (table + RLS
  here; inbox UI in M5). — *verified locally in M8*

**Acceptance:** US-10, US-11, US-12; first token p95 ≤ 3.5 s on preview; 0
canary leaks; demo question about AC units answered with ≥ 2 correct citations.
**Tests:** unit (citation mapping, renderer, prompt assembly), DB (retrieval
under each role), integration (SSE contract with mocked Claude), security
(T5, T9, T11), e2e (ask → chip → highlighted page; not-found → request).
**Closes threats:** TB6 T/I, LLM01, LLM02, LLM05, LLM08, AC1, AC2, AC6, AC7,
AC17 (part).
**Performance checks:** retrieval p95 ≤ 150 ms at 5 K chunks (seeded synthetic
load); `/ask` JS ≤ 130 KB gzip; INP ≤ 200 ms while streaming.

**As built (M3, written 2026-12-09 – 2026-12-14, verified locally in M8 on 2026-12-17).**
Migrations `20261209200000_ask_and_requests` (`conversations`, `messages`,
`requests`, `request_messages` with forced RLS and their policies; the
visibility trigger that flags `citations_revoked`; `app.try_reserve_ai_budget`,
which answers over-budget instead of raising), `20261209200100_insert_updated_at`
and `20261209200200_question_idempotency_per_user` — local Docker only.
Retrieval (`src/server/dal/retrieval.ts`) is one tagged statement under
`withUser`: exact cosine over `halfvec(1024)` and FTS on `public.cs_simple`
(unaccent + simple; the query is folded, stopwords dropped, prefixes
matched), fused by RRF (k = 60), superseded passages weighted 0.5; the floor
keeps a passage only with an FTS hit or similarity ≥ `RETRIEVAL_MIN_SIMILARITY`.
The fusion constants are cast in SQL (an untyped `0.5` in a `case` was
inferred as integer). `POST /api/chat` streams `meta → sources → delta /
citation → done`; the model writes markers as private-use characters that the
server maps to verified citations and strips from any other text; no
passages ⇒ `not_found` with no model call and no charge. Refusals go through
the server-side fallback beta (`fallbacks: "default"`); effort `medium`; the
model gets no tools. The lens is offered on every answer, not only to the
board and the demo: an owner's lens lists only what the owner may see, and
the design specifies it for both (`04-screens.md`). "Ask the board" sends the
question and a fixed note, never the conversation. `/ask` JS is checked at
floor + 40 KB in `tests/e2e/budgets.spec.ts`, because 130 KB is below the
framework floor (`docs/perf.md`). Not built: the INP and first-token
measurements (M8 on preview) and the 5 K-chunk retrieval load. Tests written,
not yet run: unit (`tests/unit/lib/{markdown,ask}.test.ts`,
`tests/unit/chat/{citations,assemble}.test.ts`, `tests/unit/evals`), DB
(`tests/db/{conversations,retrieval,retrieval-property}.test.ts`, policy
matrix for the four tables), integration (`tests/integration/{chat,requests}.test.ts`:
SSE contract with a scripted model, budget, idempotency, not-found, refusal, failure, revoked sources),
security (`tests/security/{canary-chat,unit-letters,injection}.test.ts`: T5,
T9, hostile model output), e2e (`tests/e2e/ask.spec.ts`), evals
(`tests/evals`, `docs/evals.md`).

---

## M4 — Verified extraction, registers, deadlines, review

**Goal:** documents turn into resolutions, contracts, inspections and
deadlines, each field with a verified quote, confirmed by the board.

- [x] **M4.1** Family schemas (zod → JSON Schema): assembly minutes →
  resolutions; contracts → terms; inspection reports → results, defects,
  next due; bylaws/house rules → articles. — *verified locally in M8;
  bylaws and house rules are not extracted (their articles serve answers
  through the chunker; review shows the 0-field state)*
- [x] **M4.2** Pass 1 extraction step (structured output, quote + page per
  field, `stop_reason` checks, zod validation). — *verified locally in M8*
- [x] **M4.3** Verifier: normalisation with offset map, locate/relocate,
  value-in-quote parsers for Czech numbers, money, dates, shares — property
  tests with fast-check. — *verified locally in M8* *(verifier unit tests and the
  gold-label check were run once during development: 45 passed)*
- [x] **M4.4** Pass 2 re-check with citations on custom content (cached
  prefix), `verified_by_citation`. — *verified locally in M8*
- [x] **M4.5** Tables + RLS: `extracted_fields`, `resolutions`, `contracts`,
  `inspections`, `obligations`; derive step (next due dates, defect deadlines,
  contract notice dates). — *verified locally in M8*
- [x] **M4.6** Review queue (board): quotes, badges, confirm / edit / reject,
  bulk-confirm verified, supersession proposals, suspicious-content badge. — *verified locally in M8*
- [x] **M4.7** Registers: resolutions log (topic filter, superseded chain),
  contracts (board), inspections calendar; deadlines page and "due soon" on
  the building home; owners see confirmed owner-visible items only. — *verified locally in M8*
- [x] **M4.8** Batch API path for bulk import (≥ 5 documents), polled by cron;
  results keyed by `ai_calls.id`. — *verified locally in M8* *(off by
  `AI_EXTRACT_BATCH` until AI Gateway's batch support is checked)*
- [ ] **M4.9** Extraction eval (~150 labelled fields): verified share, value
  accuracy, cost per document per model → data for **D3**. — *harness written
  (`pnpm eval:extraction`, stub / replay / live over ~218 gold fields); the
  free stub run passes 218/218 (M8, `docs/evals.md`); the live run needs the
  user's approval*
- [ ] **M4.10** Seed corpus v2: the full ~50 documents, every one labelled. —
  *16 documents, the 10 extractable ones labelled (218 fields); the rest of
  the ~50 is left*

**Acceptance:** US-07, US-08, US-09; ≥ 90 % verified fields and ≥ 95 % value
accuracy on the eval; a gas inspection with defects creates a deadline.
**Tests:** unit (verifier, parsers, derive rules), DB (register policies:
contracts board-only), integration (pipeline end to end with recorded model
responses), e2e (upload inspection → review → deadline).
**Closes threats:** LLM04, LLM05, LLM09, AC5, AC17, TB6 T (poisoning).
**Performance checks:** review page p95 ≤ 300 ms with 200 pending fields;
extraction cost per 6-page document recorded per model.

**As built (M4, written 2026-12-14, verified locally in M8 on 2026-12-17).** Migration
`20261214100000_extraction_and_registers` (local Docker only):
`extracted_fields`, `resolutions`, `contracts`, `inspections`, `obligations`,
`batch_items`, all with `building_id` and forced RLS. Fields are board-only
(stricter than the draft's V: they are working material); resolutions and
inspections copy the document's audience by trigger and reach members only
when confirmed; deadlines reach owners only when confirmed, marked for
owners and on a live document; contracts and batch items are board-only.
Inserts never carry a reviewer, and a review is signed only by its author.
The board may set `chunks.superseded` (column grant) for supersession.
The ingestion chain is `text → classify → chunk_embed → extract → recheck →
derive`: pass 1 (`extract.v1`, structured output, refusal fallback) plus the
deterministic verifier in one step (the roadmap's separate "verify" step
merged: it is pure and fast); pass 2 (`recheck.v1`) only for unverified
fields, at most 12 per document, custom-content citations with a cached
document block, `max_tokens` 1 000 (thinking cannot be disabled on
Opus 5.5, so the ADR's 400 is too tight); a cited passage confirms a field
only if the code also finds the value in it. A refusal or invalid output
finishes the step with a note (`extract_*`) instead of failing the
document, which reaches review with the partial state and a retry. With
Claude off, the gold labels stand in for pass 1 on the exact seed files
(by SHA-256); other uploads get no fields. Derive (`src/server/registers/derive.ts`)
is pure and re-run by every review action, so a confirmed field creates its
deadline in the same transaction; an edit keeps the model's first value.
Votes are stored as counts with the meeting's total, not as shares.
Supersession proposals are computed (same topic, earlier, adopted,
confirmed) and stored only when answered. The Batch path (M4.8) is behind
`AI_EXTRACT_BATCH=off`. UI: `/review`, `/review/:documentId`,
`/registers/{resolutions,contracts,inspections}`, `/deadlines`, `/more`
(the phone tab bar's "Více"), the home sections; the toast gained an
action button (Zpět, Zobrazit). Simpler than the spec, by choice: the queue
and the document detail are two pages, not a split view; the deadline row
menu (Odložit, Přiřadit) and assignees wait for M5's people picker; the
"Doplnit ručně" link goes to the manual deadline form. Not built: the review
page p95 with 200 pending fields, the cost per document (needs the live
eval), the ~50-document corpus. Tests written, not yet run: unit
(`tests/unit/verify/*`, `tests/unit/registers/*`, `tests/unit/ai/{extract,recheck}.test.ts`,
`tests/unit/lib/field-value.test.ts`), DB (`tests/db/registers.test.ts`,
policy matrix for the six tables), integration (`tests/integration/extraction.test.ts`,
scripted model), e2e (`tests/e2e/review.spec.ts`), eval
(`tests/evals/extraction.eval.ts`). The new pure unit files were run once
during development (57 passed); everything else waits for M8.

---

## M5 — Inbox: requests and announcements

**Goal:** owners' questions reach the board as an inbox; the board answers
with AI-drafted, cited replies it must confirm.

- [x] **M5.1** Tables + RLS: `request_messages`, `request_reads`,
  `announcements` (requests from M3.10 extended). — *verified locally in M8*
- [x] **M5.2** Inbox UI: list with unread state, status and category filters,
  thread view, mobile layout; announcements tab. — *verified locally in M8*
- [x] **M5.3** Escalation from chat carries the question and a link, never
  the private conversation. — *verified locally in M8*
- [x] **M5.4** Draft reply (board): retrieval as the board viewer, request text
  wrapped as data, cited draft, edit-before-send, `ai_drafted` flag. — *verified locally in M8*
- [x] **M5.5** Canary T7 (injected request text cannot pull board-only
  content into an owner-visible reply without a human). — *verified locally in M8*
- [x] **M5.6** Building home: due soon, latest decisions, unread requests,
  ask box. — *verified locally in M8*

**Acceptance:** US-13, US-14, US-15; unread counts correct for author and
board; owners never see other owners' requests.
**Tests:** DB (request policies), security (T7), e2e (owner escalates → board
drafts → edits → sends → owner sees reply, unread clears).
**Closes threats:** AC4, LLM01 (indirect via requests), LLM06 (drafts).
**Performance checks:** `/inbox` LCP ≤ 2.5 s mobile; list p95 ≤ 300 ms at
1,000 requests.

**As built (M5, written 2026-12-14, verified locally in M8 on 2026-12-17).** Migration
`20261214200000_inbox` adds `request_reads` (one row per reader and
request, `last_read_at` only moves forward) and `announcements`, both with
`building_id` and forced RLS, extends `requests` (category, status,
`last_activity_at`, origin question) and `request_messages` (`ai_drafted`,
`ai_edited`, verified `sources`), lets only the board update a request,
and adds `obligations.assignee_id` (an active board member, by policy).
Author names and units are snapshot by triggers, a message updates the
thread's activity and the sender's read state, and an owner's follow-up
reopens an answered request. Unread = `last_activity_at` after the
reader's `last_read_at`; the thread marks itself read after 2 s in view.
The draft (`POST /api/b/:building/requests/:id/draft`, SSE, board only,
same-origin JSON, 1 KB body, `RL_CHAT` per user) retrieves as the board
viewer, sends the owner's words inside a delimited `<request>` text block
(prompt `draft-reply.v1`, `AI_MODEL_DRAFT`), reserves the board member's
daily budget (`draft_reply`), streams cited text and is never stored: the
board edits plain text with `[n]` tokens and the server re-verifies every
claimed citation (chunk visible to the board, quote in the chunk, page in
range) when the reply is sent. An unedited draft needs an explicit
confirmation; a board-only source shows a warning with "Odebrat zdroj n a
větu", and owners see such a source as "neveřejný zdroj". With Claude off
a deterministic template letter cites the top passages at no cost.
Escalation from Ask opens an editable sheet (subject, message, optional
answer link); the request stores the question from the database, never
the conversation. Announcements publish at once (no edit or delete; MCP
drafts in M6). The home (M5.6) has the ask box (question handed to Ask in
sessionStorage, never the URL), the owner's next deadline, unread requests
(board) or the owner's own, current announcements and the month's AI
spend (board). The deadline row menu deferred from M4 is built:
Odložit… (date dialog), Zamítnout (hidden, undo, "Zobrazit skryté") and
Přiřadit (board member picker, initials on the row). Simpler than the
spec, by choice: the reply composer is a textarea with `[n]` tokens, not
atomic citation chips (C§24); the inbox split sits inside the 65 rem
content column (list 28 rem). Not measured yet: `/inbox` LCP and the list
p95 at 1,000 requests (M8). Tests written, not yet run: unit
(`tests/unit/lib/{inbox,format}.test.ts`, `tests/unit/inbox/draft.test.ts`
— these three were run once during development, 17 passed), DB
(`tests/db/inbox.test.ts`, policy matrix for `request_reads` and
`announcements`, board-only request updates), integration
(`tests/integration/{inbox,requests}.test.ts`), security
(`tests/security/canary-draft.test.ts`, T7), e2e (`tests/e2e/inbox.spec.ts`,
escalate → draft → edit → send → read; new request; announcement).

---

## M6 — MCP server and OAuth for Claude and ChatGPT

**Goal:** a member connects Claude.ai (and ChatGPT where the plan allows) and
gets exactly the app's permissions.

- [x] **M6.1** Better Auth `@better-auth/mcp` + `jwt()` + `@better-auth/cimd`
  (from the M1.7 spike: the server and consent exist behind `MCP_OAUTH`;
  CIMD needs a Workers-safe `fetchClientMetadataResource` with the SSRF
  rules; turn `MCP_OAUTH` on for preview once migration
  `20261208200000_oauth_provider` is on Neon);
  DCR fallback with per-IP cap and pruning; consent screen (client, redirect
  host, building choice, scopes); `mcp_connections` rows.
- [x] **M6.2** `/.well-known/oauth-protected-resource/mcp`, AS metadata
  (CIMD flag, `none` auth method, S256, `iss`), 401 with `WWW-Authenticate`,
  403 `insufficient_scope`.
- [x] **M6.3** `/mcp` with MCP SDK v2 web handler (stateless), Origin
  validation, 405 for GET/DELETE, 2025-client compatibility (fallback:
  Cloudflare `createMcpHandler` with `legacy: "stateless"`).
- [x] **M6.4** Token verification (`iss`, `aud`, `exp`, scope), live
  membership + connection check, `withUser()`, `RL_MCP`, audit for writes.
- [x] **M6.5** Tools: `search`, `fetch`, `list_documents`, `list_resolutions`,
  `get_resolution`, `list_deadlines`, `create_request`, `draft_announcement`
  — titles, hints, `outputSchema` + `structuredContent`, `cacheScope:
  private`, 20 K char cap, document text wrapped as data.
- [x] **M6.6** Settings → Connected assistants: list, last used, revoke.
- [x] **M6.7** Tests: canary T8, revocation T10 (MCP), audience and passthrough
  rejection, scope step-up, MCP Inspector CLI in CI against preview (moved
  from M1.7: needs the public preview URL with the OAuth tables); a
  2026-07-28 (`server/discover`) client; the Worker size budget (the OAuth
  server and SDK took it to ≈ 4.85 of 5 MiB gzip).
- [ ] **M6.8** Manual: connect from claude.ai (custom connector) and, if
  available, ChatGPT; record a short GIF for the README.

**Acceptance:** US-16; Claude.ai answers "what is due in the next 90 days"
through `list_deadlines`; an owner token never returns board-only data.
**Tests:** unit (tool schemas, token checks), integration (OAuth flow with a
test client: PKCE, `resource`, refresh rotation), security (T8, T10), contract
(MCP Inspector).
**Closes threats:** TB5 all, AC9, AC10, AC11, LLM06.
**Performance checks:** MCP `search` p95 ≤ 500 ms on preview; tool results ≤
20 K chars.

**As built (M6, written 2026-12-15, verified locally in M8 on 2026-12-17).** Migration
`20261215100000_mcp_connections` adds `mcp_connections` (member, building,
client, scopes, granted / last used / revoked, a per-day call counter;
`building_id`, forced RLS, own rows only) and `announcements.status`
(`draft` | `published`; drafts visible to the board only, published or
discarded by the board, published ones immutable), and lets `app.audit`
record `request.create` from an owner when the signed context carries an
MCP connection. CIMD through `@better-auth/cimd` with a Workers-safe
metadata fetch (https, public DNS names only, no redirects, 5 s, 64 KiB);
DCR capped at 10 per IP per day and pruned after 30 days unused; scopes
`documents:read` (always), `requests:write` (opt-in on the consent screen)
and `offline_access`. `/mcp` (`src/server/mcp/handler.ts`): Origin
allowlist, `requireMcpAuth` (signature, `iss`, `aud` =
`MCP_RESOURCE_URL`, expiry, scope), claims parsed with zod, `RL_MCP` per
member and building, then the live membership + connection check (revoked
or renewed grants and removed members refused; 2,000 calls a day), then
one stateless SDK handler for 2026-07-28 and 2025 clients. The eight
tools run as the member through the DAL under RLS (ADR 0010 "As built").
Settings → Connected assistants lists grants (building, permissions,
granted, last used) with Odpojit, which revokes the row, the refresh
tokens and the consent. Deviations: writes also share the app's
`RL_CHAT` request key; clients that omit `resource` stay refused; the
MCP Inspector job in CI is written but gated on the variable
`MCP_OAUTH_PREVIEW` and a preview account (runbook:
[`docs/mcp-connectors.md`](mcp-connectors.md)). `MCP_OAUTH` stays `off`
in preview and production until the migrations are on Neon. Tests
written: unit (`tests/unit/mcp/{handler,results,cimd-fetch,scopes}.test.ts`,
`formatAgo`, `requireMcpCaller` — run during development, all passing),
DB (`tests/db/mcp.test.ts`, policy matrix for `mcp_connections`),
integration (`tests/integration/mcp-oauth.test.ts`: DCR, PKCE,
`resource`, consent scopes, audience/passthrough/opaque/tampered
refusals, refresh rotation, revocation, DCR cap, pruning), security
(`tests/security/canary-mcp.test.ts`: T8, T10, writes audited as `mcp`);
the DB, integration and security files run in M8. Smoke run locally
(`scripts/spike-mcp-oauth.ts` against `wrangler dev`, 32 checks pass); it
found and fixed two bugs (column grants for Prisma's client-side insert
defaults, migration `20261215100100_insert_client_defaults`, which also
affected M2–M5 inserts; stale resource scopes). M6.8 is the user's manual
step.

---

## M7 — Demo building, private demo copies, scheduled jobs

**Goal:** a visitor clicks one button and walks the two-minute demo in a
private copy that cleans itself up.

- [x] **M7.1** Demo template building from the seed corpus (preview and
  production): `pnpm seed:demo`, all documents processed once (Batch API).
- [x] **M7.2** `POST /api/demo/start`: Turnstile + `RL_DEMO`, persona users
  via Better Auth, `app_private.clone_demo_building`, persona switcher, 24 h
  TTL, cap and recycle.
- [x] **M7.3** `scheduled()` dispatcher: batch polling, stale reservations,
  demo purge (+ R2 prefix cleanup), stuck-step reclaim, retention purge; the
  preview equivalent behind an authenticated admin route.
- [x] **M7.4** Landing page: what it is, "Try the demo", synthetic-content
  disclosure, not-legal-advice, privacy note; Czech and English.
- [x] **M7.5** Rehearse the two-minute script from the brief; fix anything
  slower than the script allows.

**Acceptance:** US-17; cold link → first answer in under 30 s; copies vanish
after 24 h; a full copy costs ≤ 10 MB of Neon storage.
**Tests:** integration (clone function: every table copied, visibility kept,
no cross-copy access), e2e (demo start → persona switch → same question,
different evidence).
**Closes threats:** AC13, AC14, TB2 E (job functions).
**Performance checks:** clone p95 ≤ 3 s; landing LCP ≤ 2.0 s mobile.

**As built (written 2026-12-15, verified locally in M8 on 2026-12-17).**
Ticked as *written* in build mode; the DB, integration and e2e suites
ran and pass in M8 step 1.
- M7.1: `pnpm seed:demo` (`scripts/seed-demo.ts`) creates the template
  (`buildings.is_demo_template`, at most one), 48 units, three template
  members without credentials, an announcement, a request from Petr, files
  the corpus as Marek and finalizes it (`POST /api/admin/demo/template`
  `finalize`: the template board confirms every verified field). Ran
  locally only (Claude off, fake embeddings, gold labels): 15 documents,
  209 confirmed fields, 10 deadlines in 54 s. The preview/production run
  (`--remote`, real embeddings, live Claude, Batch API when
  `AI_EXTRACT_BATCH=on`) is an operator step awaiting the user's approval.
- M7.2: the clone is `app.clone_demo_building`, **not `app_private`**: the
  catalog test allows app_user to execute only `app` functions, so every
  job function lives there and refuses anything but a job context; helpers
  stay in `app_private` without grants. Ids are derived
  (`md5(copy || source)::uuid`), R2 objects are shared with the template.
  Persona users are Better Auth users without a password or account row;
  the visitor becomes one only through a server-only `demoSignIn` endpoint
  (plugin `src/server/auth/demo-session.ts`). Expired copies answer
  `DemoExpiredError` in `requireMember` before the purge runs. The persona
  picker is `/[locale]/demo/[buildingId]` in the site chrome (04-screens
  § 2); the strip and the sidebar box (C§26) are in the app frame; the
  phone account sheet does not carry the rows (the strip links to the
  picker instead).
- M7.3: `src/server/jobs/plan.ts` (`dueJobs`) + `run.ts` (isolated
  failures) + `runners.ts`; stuck-step reclaim moved from every tick to
  hourly as ADR 0011 says; retention 180 days (`app.purge_retention`, never
  below 90). Preview: `POST /api/admin/jobs` (bearer `ADMIN_JOBS_TOKEN`,
  `RL_ADMIN`). Smoke-tested locally on the real Worker: an expired copy
  redirected to `/demo/expired`, the purge removed it and its users.
- M7.4: HTML answer specimen instead of a screenshot (LCP is the hero
  text); copy deviations: rate-limit line "za minutu" (the binding counts
  per minute, no video exists), the slow line names no document count (the
  corpus has 15, the spec said 52). `build:worker` refuses Turnstile test
  keys in the output; the env schema refuses them on https origins.
- M7.5: measured locally, see `docs/perf.md` § M7.

---

## M8 — Hardening and launch

**Goal:** a reviewer-ready repository and live demo with measured security,
performance, accessibility and cost.

- [ ] **M8.1** Security pass: walk the threat model line by line; headers,
  rate limits, generic errors, log PII audit, dependency audit, gitleaks,
  `/security-review` (the user runs it), fix findings. — *in progress: the review
  ([`docs/security/review-m8.md`](security/review-m8.md)) is done and its
  fix pass landed locally (C1, H1, M1–M3, L2–L6, L8, L9 fixed; L1 and L7
  partly, with reasons in the review's "Fix pass" table); the independent
  re-check's N1–N4 and N8 are fixed, N11 partly, N5–N7, N9, N10 deferred
  with reasons (§ Final fix pass); open: the preview-only checks (R2
  checksum-bound PUTs, Turnstile on preview) and the user's
  `/security-review`.*
- [ ] **M8.2** Load test with k6 on preview: 50 RPS mixed reads for 5 min with
  200 VUs (p95 < 400 ms, errors < 0.5 %); 10 RPS chat with a stubbed model
  (first byte p95 < 800 ms); rate limits and budgets return 429 /
  `over_budget` correctly; report in `docs/perf.md`.
- [ ] **M8.3** Accessibility audit, WCAG 2.2 AA: axe on every route in
  Playwright, keyboard walk-through, screen-reader announcements for streaming
  answers and upload progress, focus management, target sizes, contrast.
- [ ] **M8.4** Lighthouse CI budgets on `/cs`, `/b/:id`, `/ask`, `/inbox`
  (mobile): LCP ≤ 2.5 s, CLS ≤ 0.1, TBT budget; size-limit per route;
  web-vitals beacon to logs.
- [ ] **M8.5** Final evals (QA, extraction, injection) with numbers and cost.
- [ ] **M8.6** README: screenshots and GIF, architecture diagram, how to run
  locally, "How this maps to AWS", security summary, eval and perf numbers,
  cost report; production deploy after the user's yes.
- [ ] **M8.7** Runbook: secrets rotation (incl. context key), Neon restore
  window (6 h on Free), DLQ handling, demo reset.

**Acceptance:** all success metrics in the brief met or explained; CI green;
live demo link works from a cold start.
**Tests:** everything above, plus k6 and Lighthouse CI in the pipeline.
**Closes threats:** re-verifies all; LLM03, LLM10 (load), TB7.
**Performance checks:** all NFR targets in `02-architecture.md` § 12.

**As built (M8 step 1, 2026-12-17): the suites, locally.** Typecheck,
lint, unit, DB + integration + security canaries (Docker Postgres 17,
policy matrix over every table), migration drift, the four evals in their
free modes and Playwright (78 tests, desktop + phone, no retries) against the real
Worker on :8792 run green; the fixes are separate commits that say
whether the code or the test was wrong. The Worker budget is 7 MiB gzip
(user decision, ADR 0001) and client JS per route is back inside the
per-route budgets (`docs/perf.md` § M8), which `tests/e2e/budgets.spec.ts`
now checks on every page type. "Verified locally" above means these
suites; what only a deployed preview can show (presigned PUTs to the EU
bucket, Workers AI embeddings, live Claude, Neon latency, MCP from
claude.ai) is checked with the preview deploy and M8.2–M8.5.

**As built (M8 fix pass, 2026-12-17).** One pass over the three M8 reviews
on `feat/build`: the security review (C1/H1 budget replay, the demo AI
pool, building cap, offline demo ingestion, demo recycling only after
30 minutes, database-owned columns, named job functions and the lows —
[`review-m8.md`](security/review-m8.md) § Fix pass), the design review
(all blockers and majors, verdicts (a) and (b), most minors and polish —
[`design/reviews/M8.md`](design/reviews/M8.md) § Fix pass) and the QA
review (QA-01…09 and GAP-1…3 — [`qa/crud-and-filters.md`](qa/crud-and-filters.md)).
Product defaults chosen in the pass: a demo copy's dates are rebased from
the story date (2026-11-15) to the clone day and the template keeps one
report in review; a drafted reply searches only what its recipient may
open unless the board opts in, and a hidden source is flagged before
sending. Six migrations (`20261217100000` … `20261217100500`) and the QA
fork's two (`20261217200000`, `20261217200100`), applied to local Docker
only. Suites green locally:
typecheck, lint, format, unit, DB + integration + canaries, QA, drift,
the four free evals, Playwright desktop + phone, size-limit and the
Worker budget (numbers in `docs/perf.md` § M8 fix pass).

**As built (M8 final fix pass, 2026-12-17).** One pass over the three
independent re-checks: security N1 (aborted and killed streams are
charged), N2 (buildings nobody vouched for share an `open_month` pool),
N3, N4, N8, N11; QA-10…QA-16 (search folding, LIKE escaping and word
order, the building-cap lock, demo re-derivation, cursor range, a
resolution back in force); design N-1…N-8 and the leftovers M-2, M-9,
m-1, m-9, p-1, p-4, N-10…N-12 — each review has a "Final fix pass"
table. **This replaces the fix pass's demo default:** a demo copy no
longer rebases its dates; every date equals its cited page, and
deadlines already past on the clone day are copied as done, except the
gas revision the report in review settles. Drafts never draw on other
units' unit-only documents, opt-in or not. Five migrations
(`20261217300000` … `20261217300400`), local Docker only. Suites green
locally (counts in `docs/perf.md` § M8 final fix pass); the local demo
template was rebuilt from scratch.


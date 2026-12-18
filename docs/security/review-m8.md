# Security review — M8 (feat/build @ 72fcbda)

Independent application-security review of `git diff main...HEAD` (M2–M8 step 1)
against `docs/security/threat-model.md`, OWASP ASVS 5.0 L2 and the OWASP Top 10
for LLM Applications (2025). Report only: no code was changed.

Method: line-by-line reading of every route handler, server action, MCP tool,
the DAL entry points they use, all 17 migrations (policies, grants, every
`security definer` function), the AI call paths, storage, the edge wrapper and
the configuration; `pnpm audit --prod`; a history scan for secret patterns
(gitleaks is not installed); read-only `curl` against the Worker on :8792.
Nothing was built, migrated or load-tested.

Legend: **Verified** = confirmed by reading the exact code path end to end (and
by `curl` where stated). **Suspected** = plausible from the code, not exercised.

| Severity | Count |
|---|---|
| Critical | 1 |
| High | 1 |
| Medium | 3 |
| Low | 9 |
| Info | 9 |

---

## Critical

### C1 — AI budget bypass: replaying a draft's idempotency key gives unlimited, unbudgeted model calls (LLM10, threat model AC7)

**Verified (code path), not exercised against a live model.**

- `prisma/migrations/20261209100000_documents_and_ingestion/migration.sql:486-489`
  (`app.reserve_ai_budget`): if an `ai_calls` row with the same
  `idempotency_key` exists, its id is returned **whatever its status, owner,
  building or purpose**, and no counter is touched.
- `…/migration.sql:548` (`app.settle_ai_call`): settles only
  `status = 'reserved'`; a second settlement is a silent no-op.
- `src/server/dal/drafts.ts:97-104`: the key is `draft:<client uuid>` taken
  from the request body (`src/features/inbox/schemas.ts:80-85`).
- `src/server/inbox/draft-reply.ts:75-150`: any non-null call id is treated as
  a fresh reservation; the model is called, then settled (no-op).
- `src/app/api/b/[buildingId]/requests/[requestId]/draft/route.ts`: the only
  limit left is `RL_CHAT` (10/min per user).

**Exploit.** A board member sends `POST /api/b/:b/requests/:r/draft` with the
same `idempotencyKey` over and over. The first call reserves and settles
normally; every later call gets the settled call's id back, streams a full
Opus answer and records nothing in `budget_counters`. User-day, building-month
and global-month caps never see it (14 400 calls/day per board user at
10/min). The demo makes it unauthenticated: production config has
`DEMO_ENABLED=true` and `CLAUDE_MODE=live` (`wrangler.jsonc:206,221`); every
visitor can switch to the board persona *Marek* (`src/lib/demo.ts:11`) in a
copy that already has requests (seeded template), and each new copy (3/min per
IP) adds another board user. The only bound left is the Anthropic Console or
AI Gateway spend limit, which then cuts AI for every real building as well.

**Fix.**
1. In `reserve_ai_budget`, return the existing row only if
   `status = 'reserved'` **and** `user_id is not distinct from v_uid`,
   `building_id = p_building` and `purpose = p_purpose`. Otherwise raise a
   `conflict` hint (or return null). Do this in a new migration.
2. In the app, treat a replayed key as a conflict, not as a reservation:
   `startDraft` / `startTurn` must refuse to call the model unless the
   reservation was created in this transaction (for example, return
   `(id, created boolean)` from the function).
3. Namespace keys server-side: `draft:${userId}:${key}`,
   `chat:${userId}:${key}`.
4. Add a DB test: same key twice ⇒ second call refused; and an eval or
   integration test that counts `budget_counters` after a replay.

---

## High

### H1 — Chat: another user's idempotency key gives a free, unbudgeted answer (LLM10)

**Verified (code path).** Same root cause as C1, on a different path.

- `src/server/dal/conversations.ts:99-103`: the replay check reads `messages`
  under RLS, so it sees only the caller's own messages.
- `src/server/dal/conversations.ts:192-199`: `try_reserve_ai_budget` with
  `chat:<client key>` returns **another user's** existing call id (the
  function is `security definer` and sees all of `ai_calls`), with no budget
  check.
- `src/server/chat/stream.ts:101-133`: the answer streams to the client.
- Only after that does `finishTurn` (`conversations.ts:274-306`) fail: the
  `messages_insert` policy (`20261209200000_ask_and_requests/migration.sql:226`)
  refuses an `ai_call_id` the caller does not own. So the answer is never
  stored and the call is never settled.

**Exploit.** User B asks with key K, which reserves and pays once. Users A1…An,
in any building that has passages above the floor (the building check runs
only on a new reservation), then ask with the same K. Each gets a full streamed
answer. Nothing is counted against their day, their building or the global
month. In the demo, one visitor has three personas per copy and can start new
copies, so one paid call buys an unbounded number of free ones.

**Fix.** The fix for C1 (ownership and `reserved` checks in
`reserve_ai_budget`, per-user key namespace) closes this too. Also return
`conflict` when the reservation belongs to someone else, so the model is never
called.

---

## Medium

### M1 — One shared global AI cap; demo copies and new buildings each get a fresh building budget (LLM10 denial of service)

**Verified (configuration and code).**

`app.reserve_ai_budget` limits per building month, user day and one global
month (`AI_GLOBAL_MONTHLY_LIMIT_USD=20` in production). Every demo copy is a
new building with its own `AI_BUILDING_MONTHLY_LIMIT_USD` and three new users
with their own daily allowances. `createBuildingAction`
(`src/features/buildings/actions.ts:29`) has no rate limit or Turnstile.

**Exploit.** Even after C1 and H1 are fixed, a script that starts demos at the
`RL_DEMO` rate can drain the single global month: questions, drafts as Marek,
and uploads of 20 MB PDFs, which trigger classify, transcribe and extract
charged to the copy. Signed-up accounts that create buildings and upload can
do the same. Once the cap is reached, AI is off for every real building until
the month ends.

**Fix.**
- Give demo copies their own global pool, for example a `demo_month` scope or
  a `building.is_demo` check in `reserve_ai_budget`, with lower per-copy limits.
- Turn off live transcription and extraction for uploads inside demo copies.
- Rate-limit `createBuildingAction` (RL_AUTH or a new `RL_BUILDING`).

### M2 — Any visitor can recycle (destroy) other visitors' demo copies; preview has no Turnstile (threat model AC14)

**Verified (code).** `clone_demo_building` expires the oldest copies beyond
`p_max_active-1` (`20261215200000_demo_copies/migration.sql:171-177`), and
`/api/demo/start` then purges them. On preview, `TURNSTILE_MODE=off` and
`DEMO_MAX_ACTIVE_COPIES=10`, so one IP at 3 starts a minute expires every
active visitor's copy within about 4 minutes. Their sessions, users and work
are deleted. On production, Turnstile raises the cost but the same loop works
with solved challenges (cap 40).

**Fix.**
- Recycle only copies older than a minimum age, for example 30 minutes, and
  answer `unavailable` ("demo is full") instead of evicting fresh copies.
- Or count active copies per IP tag and refuse at a small per-IP number.
- Enable Turnstile on preview before it is shared.

### M3 — `insert_client_defaults` and older grants let `app_user` choose values the DB should own (defense in depth for ADR 0004)

**Verified (migrations), exploitable only through an app bug or injection.**

- `20261215100100_insert_client_defaults/migration.sql:14-21` grants INSERT on
  `created_at` for several tables, plus `requests.last_activity_at`,
  `mcp_connections.day_calls` and `messages.citations_revoked`.
- `20261215100000_mcp_connections/migration.sql` grants UPDATE on
  `day_calls` and `call_day` to the member.
- `request_messages.created_at` feeds
  `requests.last_activity_at = greatest(…)` in
  `app_private.request_message_activity`.

**Failure scenario.** Any future DAL path that spreads client input into
Prisma `data` lets an owner:
- pin a request at the top of the board's inbox for good (future
  `created_at`);
- reset their MCP daily cap (`day_calls = 0`);
- insert history turns marked "not revoked", which `loadHistory` feeds back to
  the model.

The migration's comment calls these grants harmless. That holds only while
every caller is the trusted DAL, and RLS exists for the case where that
assumption fails.

**Fix.** Add a `BEFORE INSERT` trigger (or `DEFAULT` plus a trigger) that
forces `created_at := now()` and `last_activity_at := now()`, and
`day_calls := 0`, `citations_revoked := false` on insert. Move the
`day_calls` / `call_day` update into a `security definer`
`app.count_mcp_call()` and revoke the column grants.

---

## Low

### L1 — Presigned PUT stays valid for 10 min after confirmation: the PDF can be swapped after indexing; rejected uploads leave their objects behind

**Verified (code).** `src/server/storage/r2.ts:23-37` signs only the key and
the content type. Nothing makes the PUT one-shot. `confirmUploadAction`
(`src/features/documents/actions.ts:150-190`) checks size and header once. The
consumer checks the SHA-256 once (`src/server/ingest/pipeline.ts:133`). The
file route serves whatever is in R2.

**Scenario.** A board member, or any demo visitor in their own copy, uploads
PDF A, waits for ingestion, then PUTs PDF B to the same URL. Owners now see B
while the answers quote A. Separately, a PUT larger than 20 MB (presigned PUTs
carry no length limit) or one that is not a PDF is rejected, but its object
stays in R2 forever (outside demo prefixes).

**Fix.**
- Sign `x-amz-checksum-sha256` (R2 supports it) with the declared SHA-256 and
  `If-None-Match: *`, so the PUT can only create exactly that file once.
- Delete the object in `rejectUpload`.
- Optionally re-check the SHA-256 when serving.

### L2 — `verifiedSources` does not scope chunks to the request's building

**Verified (code).** `src/server/dal/requests.ts:518-521`.

**Scenario.** A board member of buildings A and B cites a B chunk in a reply in
A. The quote text is stored in A's `request_messages`. Readers in A get it
hidden on read (`visibleChunks` re-check), so nothing leaks today, but B's text
is stored in A's rows.

**Fix.** Add `buildingId: viewer.buildingId` to the `where`.

### L3 — MCP tool outputs: only `fetch` and `get_resolution` quotes are delimited (LLM01 for the connected assistant)

**Verified (code).** `src/server/mcp/tools.ts`:
- `306` (search `snippet`);
- `429` and `472` (resolution `text`, extracted from documents);
- `525` (deadline `detail`).

These go out as plain JSON strings next to a generic notice. A PDF with
injected instructions reaches the member's assistant without the
`<document>` wrapper.

**Fix.** Pass document-derived strings through `quoteDocument`, or a shorter
inline delimiter, and keep the notice.

### L4 — Model output may link to any same-origin path, including the OAuth authorize flow

**Verified (code).** `src/lib/markdown.ts:104` accepts any path starting with
`/`.

**Scenario.** An injected document makes the answer render a link to
`/api/auth/oauth2/authorize?client_id=<attacker DCR client>&…` or
`/oauth/sign-in?…`. The victim lands on our real consent screen for an
attacker client. The consent screen still shows the redirect host and an
"unknown client" warning, which limits the damage.

**Fix.** Allow only `/{cs|en}/b/{currentBuilding}/…` paths in rendered answers.

### L5 — Demo template users can be pre-registered before the remote seed runs (template takeover race)

**Suspected (code).** `scripts/seed-demo.ts:78-90` reuses an existing
`auth_users` row by e-mail (`<key>.template@demo.invalid`). Sign-up accepts
any syntactically valid e-mail, `.invalid` included
(`src/features/auth/schemas.ts:4`).

**Scenario.** On a fresh environment, between deploy and
`seed:demo --remote`, an attacker signs up as `marek.template@demo.invalid`
with a password. The seed then makes that account board of the template. The
attacker can edit the template, and every future demo copy clones it.

**Fix.**
- Refuse sign-up for `@demo.invalid` and other reserved TLDs.
- Make the seed fail if a template user already has an `auth_accounts` row.

### L6 — Turnstile: empty `action` accepted, hostname not checked

**Verified (code).** `src/server/platform/turnstile.ts:51` accepts a token
whose action is missing or empty. The `hostname` field of the siteverify
answer is never compared with ours. The code relies on dashboard
configuration alone.

**Fix.** On deployed origins, require `action === expected` and
`hostname === new URL(BETTER_AUTH_URL).hostname`. Test keys are already
refused there.

### L7 — Preview has no per-account sign-in throttle and no CAPTCHA

**Verified (code and config).**
- `src/features/auth/actions.ts:114-130`: `RL_SIGNIN` runs only when
  Turnstile is enforced.
- Preview has `TURNSTILE_MODE=off` (`wrangler.jsonc`).
- So the only limit on preview is `RL_AUTH` at 10 per minute per IP. That
  allows distributed password guessing against any account, and scripted
  sign-up and demo spam.

**Fix.**
- Apply `RL_SIGNIN` per account whatever the Turnstile mode, and lock out
  after N failures.
- Enable Turnstile on preview before the URL is shared.

### L8 — `batch_items.actor_user_id` is chosen by the inserting board member

**Verified (migration), defense in depth.** The `batch_items_board` policy
(`20261214100000_extraction_and_registers/migration.sql:420`) checks only
`building_id`. The cron then "acts as" `actor_user_id`
(`app.batch_items_due`). An app bug could make the cron run as another user.

**Fix.** Add `with check (actor_user_id = app.current_user_id())`.

### L9 — Job context is all-or-nothing

**Verified.** Any signed `{"k":"job"}` context may call every job function:
clone, delete a copy, purge retention, list stale steps, and so on. The job
name is never checked (`app_private.require_job`). A bug in one job path,
for example the public demo start's `after(purge_demo)`, has the power of all
the others.

**Fix.** Pass the expected job name to `require_job('purge_demo')` and compare
it with `ctx->>'job'`.

---

## Info

- **I1** — Sessions have a 30-day sliding life with no absolute maximum
  (`src/server/auth/better-auth.ts:42`). ASVS 5.0 V7.3 expects an absolute
  lifetime or re-authentication for L2. There is also no breached-password
  check (V6.2.12) and no e-mail verification (accepted under D4: e-mail
  squatting is possible).
- **I2** — `pnpm audit --prod`: 1 moderate, `terser < 5.51.3` (sourcemap
  `sourcesContent`). It is reached through
  `@opennextjs/cloudflare > @opennextjs/aws > @node-minify/terser`, a
  build-time tool, and does not ship in the Worker.
- **I3** — The history scan for secret patterns found only the test
  placeholder `sk-ant-test-000…`. `.env`, `.dev.vars*` and `.env.owner` are
  git-ignored. Locally `.env.owner` (Neon **owner** URLs) is mode `0644`;
  `chmod 600` is recommended. gitleaks is not installed; run
  `gitleaks detect --no-banner` in CI.
- **I4** — The internal dispatch token and the DCR IP tag are HMACs derived
  from `BETTER_AUTH_SECRET` and `DB_CONTEXT_HMAC_KEY` with domain labels.
  This is acceptable, but rotating either secret also rotates these.
- **I5** — `curl` against :8792 (**verified**):
  - `/api/internal/jobs` and the variants `%69nternal`, `/API/`,
    trailing `/`, `/cs/api/…` and `%2F` all return 404;
  - `/api//internal/jobs` gets a 308 to the normalised path, which then hits
    the edge block (and the token check);
  - `/api/chat` without an Origin, with a foreign Origin, or as `text/plain`
    returns 403/415;
  - `/api/demo/start` without an Origin returns 403;
  - `/api/admin/jobs` without a token returns 404;
  - `/api/auth/sign-in/email` and `/api/auth/get-session` return 404 (Better
    Auth's routes are not mounted);
  - `/mcp` and `/.well-known/oauth-*` return 404 while `MCP_OAUTH=off`;
  - the CSP has nonces, `strict-dynamic`, `frame-ancestors 'none'`,
    `object-src 'none'` and `form-action 'self'`; XFO, nosniff,
    Referrer-Policy, COOP and Permissions-Policy are present.
- **I6** — `/api/admin/diagnostics/{context,queue}` check `RL_ADMIN` only
  after the bearer token, and `diagnostics/context` not at all. With a 256-bit
  token this is not exploitable; it is inconsistent with `admin/jobs`.
- **I7** — Better Auth's logger forwards `message` through the scrubbing
  logger. The `message` key is not on the denylist, so the scrubbers (e-mail,
  bearer, JWT, URL credentials) are the only guard; the extra arguments are
  dropped. Prisma and Postgres error messages are logged with `error`; check
  constraints carry no row values in `message`, so this is acceptable.
- **I8** — The OAuth login cookie `pd-oauth` stores unsigned authorize
  parameters (`src/features/mcp/oauth-routes.ts:85-104`). It can only resume a
  same-origin authorize request, which re-verifies and still requires
  consent, so this is acceptable.
- **I9** — `app.reserve_ai_budget` takes period limits from the caller (the
  first reservation of a month fixes them). This only matters if the app is
  compromised; consider reading limits from `app_private.settings`.

---

## Checked and found sound

- **Two layers of authorization.** Every route handler and every exported
  server action calls `requireUser`, `requireMember` or `requireBoard`
  (`guardRoute` maps errors to 401/404). The only actions without one are
  sign-up, sign-in, sign-out and the invite-code cookie actions, which are
  public by design and rate-limited. DAL lookups by id are scoped by
  `buildingId` or run in job context. Forbidden ⇒ `not_found` throughout.
- **RLS.**
  - All 39 tables have RLS enabled **and forced**.
  - Every `security definer` function has `set search_path = ''`.
  - EXECUTE is revoked from PUBLIC by default privileges and granted
    explicitly.
  - Every job-only function calls `require_job()` or checks the actor kind.
  - Composite FKs `(building_id, x_id)` pin children to their building.
  - Visibility is copied and propagated by triggers.
  - Author names are snapshotted by triggers.
  - `demo_copies` is select-only for its members.
  - The persona list behind `switchPersonaAction` is therefore trustworthy.
- **Demo session.** `demoSignIn` is `createAuthEndpoint.serverOnly`. In
  better-call 1.4.6, `router.mjs:22` skips `SERVER_ONLY` endpoints, so the
  endpoint is not on any HTTP route. Its two callers (demo start after
  RL + Turnstile; persona switch limited to personas of the same copy)
  authorise first.
- **MCP.**
  - `requireMcpAuth` verifies signature, `iss`, `aud = MCP_RESOURCE_URL`,
    `exp` and `azp`; there is no passthrough.
  - `documents:read` is required on every call; `requests:write` is checked
    again inside the write tools.
  - Membership and the connection are loaded live, and the grant must
    predate `iat`.
  - Limits: `RL_MCP` and a daily cap.
  - Results are capped at 20 000 characters; `fetch` and quotes are wrapped
    in `<document>` with closing tags neutralised.
  - Origin is allowlisted.
  - DCR is capped per IP and pruned.
  - The consent screen shows the redirect host and warns about non-CIMD
    clients.
  - The CIMD fetcher allows https only, refuses IP literals and private
    suffixes, follows no redirects, and caps time and size;
    `global_fetch_strictly_public` is set.
- **AI.**
  - The chat model has no tools; passages are `search_result` blocks.
  - No passages ⇒ no call.
  - Citations are mapped only into the retrieved set.
  - `output_config.format` is used only on the structured (non-citation)
    calls, which check `stop_reason`.
  - No transaction is open across a model call: `startTurn`/`finishTurn` and
    `startDraft`/settle each run in short separate transactions.
  - Markdown is rendered as React text: no HTML or images, and only
    same-origin path links (see L4).
  - Owner text in draft prompts has `<`/`>` neutralised and is delimited as
    data.
- **Storage.**
  - Keys are ids only.
  - The presign covers one key and one content type.
  - Confirmation checks size and `%PDF-`; the consumer re-hashes.
  - Files are served after an RLS lookup with a fixed filename, `nosniff`
    and `no-store`.
  - Range parsing is bounded.
  - `deletePrefix` refuses anything but `b/<uuid>/`; template objects are
    shared and never under a copy's prefix.
- **Secrets and configuration.**
  - `.env` is absent.
  - Turnstile test keys are refused on https origins by the env schema.
  - Hyperdrive caching is documented as disabled.
  - Observability redacts query strings; the request log records the path
    only.
- **Logging.** The redacting logger drops denylisted keys and scrubs
  e-mails, tokens, JWTs and URL credentials. Chat, draft and ingest logs carry
  ids, counts and costs only.

---

## Fix pass (2026-12-17)

The findings above are unchanged; this table records what happened to each.
Commits are on `feat/build`. Migrations are applied to local Docker only
(Neon follows from `main` after green CI).

| ID | Status | Where |
|---|---|---|
| C1 | fixed | `3ab1dbf` — `app_private.reserve_ai_budget` returns an existing reservation only to the same user, building and purpose while it is still `reserved`; the interactive path (`try_reserve_ai_budget`) never reuses one; keys are namespaced `purpose:user:key` (`reservationKey`). Replay gives `conflict` with no model call: `tests/security/budget-replay.test.ts`, `tests/db/documents.test.ts` |
| H1 | fixed | `3ab1dbf` — as C1: another member's key is a conflict, never her answer (`tests/security/budget-replay.test.ts`) |
| M1 | fixed | `3ab1dbf` — demo copies reserve against their own `demo_month` pool (¼ of the global month) and a copy month of 1/10 of a building's; `48fda18` — uploads in a demo copy are processed offline (no transcription, gold labels or nothing for extraction, no batches); `87bfb3a` — building creation is rate-limited (`RL_AUTH`, per user) and capped at five a day in `app.create_building` |
| M2 | fixed | `0856d26` — only copies older than 30 minutes are recycled; at the cap the start answers `demo_full` (503, "Všechny kopie dema jsou právě obsazené…"). Turnstile on preview stays an operator step before the URL is shared (`docs/infra/cloudflare.md`) |
| M3 | fixed | `547d2e7` — a `BEFORE INSERT` trigger owns `created_at` (clock time), `last_activity_at`, `published_at`, `day_calls`/`call_day`, `citations_revoked` and `suspicious_content` when `app_user` inserts; the MCP counter moved into `app.count_mcp_call()` and the column UPDATE grant is revoked (`tests/db/server-owned.test.ts`) |
| L1 | partly fixed | `515cf79` — a rejected upload's object is deleted at once. **Deferred:** binding the presigned PUT to the declared SHA-256 with `If-None-Match: *`. It needs the browser to send two more signed headers, an R2 CORS change on both EU buckets and a check against real R2 — none of which can be verified locally (local uploads go through the Worker). Until then the consumer's SHA-256 check and the 10-minute URL bound the swap window; tracked for the preview verification step |
| L2 | fixed | `766c781` — `verifiedSources` is scoped to the request's building (`tests/integration/inbox.test.ts`) |
| L3 | fixed | `ea79cbf` — search snippets, resolution texts and deadline details are wrapped in `<document>` like fetch (`tests/security/canary-mcp.test.ts`) |
| L4 | fixed | `29d15bf` — answer links survive only as `/{cs\|en}/b/<current building>/…` with plain path segments (`isBuildingPath`, `tests/unit/lib/markdown.test.ts`) |
| L5 | fixed | `781cd9e` — sign-up refuses `@demo.invalid`; `90d1463` — the remote seed refuses a template user that has credentials |
| L6 | fixed | `ee4e8f3` — on an https origin siteverify must answer our exact action and hostname (`tests/unit/platform/turnstile.test.ts`) |
| L7 | partly fixed | `f5d7e70` — `RL_SIGNIN` caps every account at three attempts a minute whatever the Turnstile mode (`tests/unit/auth/sign-in.test.ts`). **Deferred:** a lockout after N failures (needs a failure counter in Better Auth's tables or a hook; the per-account cap already bounds guessing to ~4 300 a day) and Turnstile on preview (operator step) |
| L8 | fixed | `547d2e7` — the `batch_items` policy requires `actor_user_id = app.current_user_id()` |
| L9 | fixed | `0856d26` — demo and retention functions require their named jobs (`app_private.require_job(name)`); `418dc7b` — `stale_ingest_steps`, `release_stale_ai_reservations` and `batch_items_due` too |
| I1–I9 | not in scope | informational. I3: gitleaks already runs in CI (`.github/workflows/ci.yml`); `chmod 600 .env.owner` is a local step for the author |

---

## Re-check (independent, 2026-12-17)

A second reviewer, who wrote none of the code and did not do the first review,
read `git log --stat 617af5e..HEAD`, the migrations `20261217*` and the changed
DAL, actions and routes. Method:

- `pnpm test:db`: 494/494 passed. `pnpm test`: 560/560 passed.
- Probe SQL against `pamet_domu_test` as `app_user` (`set local role app_user`)
  with HMAC-signed `app.ctx` contexts. Probe rows were removed afterwards.
- Catalog queries for `security definer`, `search_path`, EXECUTE and column
  grants.
- Read-only `curl` to :8792.

No code or migration was changed.

### Verification of the fix pass

| ID | Verdict | Evidence |
|---|---|---|
| C1 | **verified** | Probe as user U1, same building: `try_reserve_ai_budget` with a used key raises hint `conflict`, also while the first row is still `reserved`. The non-fresh `app.reserve_ai_budget` returns the existing id only for the same user, building and purpose while `reserved`. Another purpose raises `conflict`. After settlement it raises `conflict`. A race of two transactions with one key: the second blocks on the counter rows, then fails with `23505` on `ai_calls_idempotency_key_key`. `startTurn` and `startDraft` map both `23505` and `conflict` to `conflict` before any model call. Keys are `purpose:userId:key`. |
| H1 | **verified** | The same key as user U2 (same building) raises `conflict` on both paths. U2's `settle_ai_call` on U1's reservation is a no-op (`user_id is not distinct from current_user_id()`). A key from another building is refused at the membership check first. The replay class is closed. A *different* path to unbudgeted calls (abort or disconnect) is new finding **N1** below. |
| M1 | **incomplete** | The demo part holds. `is_demo_building` routes copies to `demo_month` (¼ of the global month), a copy's month is 1/10, and demo uploads run offline (`claim.demoCopy` → `offlineDeps`). The signed-up-account part does not: see **N2** (production: global $20, building $5, five buildings a day ⇒ one account can still take the whole global month in one day) and **N3** (the daily cap races). |
| M2 | **incomplete** | Fresh copies are protected: only copies older than 30 min are recycled, and the recycle rolls back with the `demo_full` raise. Every copy older than 30 minutes can still be evicted by anyone, and one IP can hold the demo full. See **N6**. Turnstile on preview is still an open operator step. |
| M3 | **verified (insert path)** | Probe: an owner inserting a request with `created_at`/`last_activity_at = 2099-01-01` gets clock time; `author_name` is re-snapshotted. `count_mcp_call` is a definer function with `search_path=''` that checks user kind, own row, live membership and `granted_at <= iat`. `has_column_privilege` shows UPDATE on `call_day`/`day_calls` revoked. Residual UPDATE grants and the `messages` insert grants are listed in **N9** (info). |
| L1 | **partly fixed (as recorded)**, residual wider than stated | The delete runs only inside `confirmUploadAction` (`src/features/documents/actions.ts:163-172`). The presigned URL stays valid for its 10 minutes, so a PUT *after* the rejection recreates the object, which then belongs to a `failed` row nobody sweeps. An upload that is never confirmed also stays forever: no job deletes `uploading` rows or their objects. See **N7**. |
| L2 | **verified** | `verifiedSources` filters `buildingId` (`src/server/dal/requests.ts:520-532`). |
| L3 | **verified**, small residual | `quoteSnippet` wraps the snippet, resolution `text` and deadline `detail`. Titles extracted from documents (`resolutions.title`, `obligations.title`) still go out bare (`src/server/mcp/tools.ts:305,429,472,525`); they are short. Info. |
| L4 | **verified** | `isBuildingPath` (`src/lib/markdown.ts`) allows only `/{cs,en}/b/<current uuid>` with `[\w-]+` segments. No dots, `%`, backslash or `//` can pass. No page under `/b/<id>` turns a query parameter into a redirect. |
| L5 | **verified** | `SignUpInput` trims and lower-cases before the `@demo.invalid` check, and Better Auth's sign-up route is not mounted. The remote seed refuses a template user that has an `auth_accounts` row. |
| L6 | **verified** | On an https `BETTER_AUTH_URL`, `answered === action && hostname === config.hostname`. The lenient branch is used only for http origins. |
| L7 | **partly fixed (as recorded)** | `RL_SIGNIN` is keyed on the normalised e-mail, so case variants do not multiply it. It now applies whatever the Turnstile mode. With Turnstile off it also gives a targeted lockout: see **N5**. |
| L8 | **verified** | `batch_items_board` `with check` contains `actor_user_id = current_user_id()`. |
| L9 | **verified, one regression and a residual** | All 8 job functions call `require_job(<name>)`, and the zero-argument `require_job()` is dropped. Every caller uses the matching name, **except** `pendingTemplateSteps`: see **N4**. `app.settle_ai_call` and `app.audit` still accept *any* job context; a probe as job `invite-preview` may settle any reservation at any cost. Info. |

**Catalog check.**
- All 40 functions in `app` and `app_private` have `search_path=""`.
- `app_user` has no USAGE on `app_private`.
- `auth_svc` executes none of the `app`/`app_private` functions.
- The new definer functions (`app_private.is_demo_building`, `reserve_ai_budget`, `require_job`, `refuse_supersession_cycle`) are revoked from PUBLIC.
- `app.count_mcp_call` is granted to `app_user` on purpose.

### New findings

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 1 |
| Medium | 1 |
| Low | 6 |
| Info | 4 |

#### N1 (High) — A stopped or disconnected stream is never charged: drafts are free when aborted, and a killed stream ends as a cost-0 "stale" release (LLM10)

**Verified (code path).** Whether it is exploitable on workerd depends on how
the runtime handles the stream when the client goes away. Exploitable under
Node (`next dev`).

- `src/server/inbox/draft-reply.ts:150-159`: if no `final` event arrived,
  **including `signal.aborted`** (the board member's [Zastavit] or a closed
  connection), the reservation is released with cost 0
  (`releaseAiCall` → `settle_ai_call(…, p_released => true)`).
  - The input tokens are already billed by Anthropic, and so is every output
    token streamed so far.
  - The chat does the opposite on purpose: `src/server/chat/stream.ts:149-169`
    charges the estimate when the stream is stopped.
- `prisma/migrations/20261217100500_named_job_functions/migration.sql:38-41`:
  a reservation left `reserved` is settled by the cron with
  `cost 0, released = true`. Two things leave one `reserved`: the Worker
  cancelling the invocation when the client disconnects (pending I/O outside
  `waitUntil` is cancelled), or an isolate crash. In that case neither the
  chat's `finishTurn` nor the draft's release/settle runs.

**Exploit.**
- A board member, or **any anonymous demo visitor as Marek** in production
  (`DEMO_ENABLED=true`, `CLAUDE_MODE=live`), posts
  `/api/b/:b/requests/:r/draft` with a fresh key and reads the SSE deltas.
- They close the connection just before `message_stop`. They keep almost the
  whole draft, and the ledger records $0.
- The only limit is `RL_CHAT` (10/min per user), across three personas per
  copy and new copies.
- With the disconnect variant the chat behaves the same way. The reservation
  only blocks budget for 15 minutes, so real spend is bounded by roughly
  `global limit × 96` per day while the counters show nothing.
- The only backstop is the Anthropic or Gateway spend limit, which also cuts
  AI for every real building.

**Fix.**
1. A draft stopped after the model call started is settled at the
   reservation's estimate (`released = false`, `stop_reason = 'aborted'`), as
   the chat does.
2. `release_stale_ai_reservations` charges a stale reservation its estimate
   (`p_cost = reserved_micro_usd`, `released = false`, `stop_reason =
   'stale'`), unless the call is known never to have reached the model. For
   example, set a `model_started_at` flag just before the call and release at
   0 only when it is null.
3. Keep the settlement alive after a disconnect: run the stream's tail under
   `ctx.waitUntil`, or enable `enable_request_signal` and settle on abort.
4. Add tests: an aborted draft moves `budget_counters.spent_micro_usd` by the
   estimate, and a stale reservation is charged.

#### N2 (Medium) — One signed-up account can still exhaust the global AI month in one day (M1 residual)

**Verified (configuration and code).**
- `app.create_building` allows 5 buildings per user per 24 h
  (`20261217100300_create_building_daily_cap/migration.sql:20-24`).
- Each building gets its own `building_month`: $5 in production, against a
  global month of $20 (`wrangler.jsonc:216-217`).
- Ingestion (classify, transcribe, extract, recheck) is charged to the
  building and the global month only, never to the uploader
  (`src/server/dal/ai-calls.ts:30-41` passes `null` as the user-day limit).

**Exploit.** One free account (no e-mail verification) creates 4–5
buildings and uploads large scanned PDFs at `RL_UPLOAD` (20 a minute).
`AI_TRANSCRIBE=on` and Opus extraction run until the global month is gone.
AI is then off for every real building until the month ends.

**Fix.** Do at least one of these:
- give ingestion a per-*creator* or per-*uploader* month scope;
- give new buildings a small starting month (for example $0.50) until an
  operator or a member count raises it;
- cap new accounts' AI spend across all their buildings.

A global month that is smaller than five building months is the core issue.

#### N3 (Low) — The five-a-day building cap races

**Verified (probe).** Three concurrent `app.create_building` calls by a user
who already had four buildings all succeeded, so the user ended with 7. The
count in the function takes no lock.

**Fix.** Before counting, take `pg_advisory_xact_lock(hashtext('create_building:' || v_uid))`.

#### N4 (Low, functional regression from L9) — `pendingTemplateSteps` runs as job `demo.template` but calls `stale_ingest_steps`, which now requires `reclaim_ingest`

**Verified (probe).** Job context `demo.template` →
`ERROR: job context reclaim_ingest required`.
- Code: `src/server/dal/demo.ts:149-156`, `20261217100500_named_job_functions/migration.sql:13`.
- `POST /api/admin/demo/template {"action":"ingest"}` therefore answers 500.
- `pnpm seed:demo --remote` (`scripts/seed-demo.ts:279`) cannot seed the
  template on preview or production.
- It fails closed, and no test covers it.

**Fix.** Either sign `reclaim_ingest` in `pendingTemplateSteps`, or add a
template-only definer function under `demo.template`. Add a DB test that runs
it under its job name.

#### N5 (Low) — With Turnstile off, the per-account sign-in limit locks a known account out

**Verified (code).** `src/features/auth/actions.ts:116-117`: three attempts a
minute per e-mail, from anywhere, and then `rate_limited` with no CAPTCHA
fallback when `TURNSTILE_MODE=off` (preview).

**Scenario.** On preview, anyone who knows a member's e-mail sends three bad
attempts a minute from any IP. The member cannot sign in. On production the
member gets a challenge instead, which is fine.

**Fix.** Enable Turnstile on preview, which is already the deferred operator
step. Until then, accept this or key the limit on e-mail plus IP.

#### N6 (Low) — The demo can be held full, and copies older than 30 minutes are still evicted on demand (M2 residual)

**Verified (code).** `20261217100200_demo_fair_use_and_dates/migration.sql:86-99`.

**Scenario.**
- Preview (no Turnstile, cap 10, `RL_DEMO` 3/min): one IP fills the cap in
  about 4 minutes and answers `demo_full` to everyone else. Thirty minutes
  later each new start by that IP evicts the oldest copies first, which are
  the legitimate visitors' copies, older than the attacker's.
- Production: the same with solved challenges and cap 40.
- Separately, the demo AI pool is small: `demo_month` = $5, a copy month =
  $0.50. About ten scripted copies make every demo answer "over budget" for
  the rest of the month. That is acceptable for protecting real buildings,
  but it is a cheap way to break the showcase.

**Fix.**
- Count active copies per IP tag (an HMAC of the IP, as for DCR) and refuse
  above 2–3.
- Raise the minimum recycling age towards the TTL, or recycle by least
  recent activity.
- Enable Turnstile on preview.

#### N7 (Low) — Orphaned R2 objects after a rejected or never-confirmed upload (L1 residual)

**Verified (code).** `src/features/documents/actions.ts:154-172` deletes only
at confirm time.

**Scenario.**
- A board member, or any demo visitor (whose prefix is purged after 24 h),
  PUTs again with the still-valid URL after confirm rejected and deleted the
  object. Up to R2's single-PUT maximum stays under a `failed` row.
- Or the member never calls confirm. Outside demo prefixes nothing ever
  removes either object.

**Fix.** Add a cron sweep that deletes the object of `uploading` rows older
than 1 h and of `failed` rows whose `processing_error` is one of the confirm
codes, then soft-deletes the row. Signed `Content-Length` plus
`If-None-Match: *` remain the real fix (deferred).

#### N8 (Low) — Demo-pool reservations leak when a copy is purged mid-call

**Verified (schema), not exercised.** `ai_calls.building_id` and `user_id`
are `ON DELETE SET NULL`. A copy recycled during a chat or draft is deleted
at once by `after(purge_demo)`, so:
- the persona's settle no longer matches (`user_id` is now null);
- the stale-release job settles with `is_demo_building(null) = false`, so
  `demo_month.reserved_micro_usd` is never decremented
  (`20261217100100_ai_reservation_ownership/migration.sql:199-206`).

The demo pool shrinks by each leaked estimate until the month ends.

**Fix.** Store an `is_demo` flag on the `ai_calls` row at reservation and use
it in `settle_ai_call`, or skip purging copies that still have `reserved`
calls.

#### Info

- **N9 — M3 residual grants (defense in depth).**
  - `app_user` keeps UPDATE on `announcements.published_at` (board),
    `conversations.turn_count`/`last_message_at` (own; resets the turn cap),
    `documents.suspicious_content` (board; the pipeline needs it, as the
    uploader), and `mcp_connections.granted_at`/`revoked_at` (own; can
    back-date a grant or un-revoke).
  - `app_user` also keeps INSERT on `messages.role/status/content/citations`
    for its own conversations, so it can forge assistant turns that
    `loadHistory` replays. Only the user's own conversation and budget are
    affected.
  - Forcing `citations_revoked := false` on insert is not a protection: false
    is already the default and the "not revoked" state.
- **N10 — `resolutions.superseded_by_id` has a single-column FK**
  (`resolutions_superseded_by_id_fkey`), unlike the composite
  `(building_id, …)` FKs elsewhere.
  - The app scopes it (`src/server/dal/review.ts:493-507`), but the database
    would accept a successor in another building.
  - Two concurrent supersessions in opposite directions can each pass the
    acyclic trigger under READ COMMITTED. The reader's walk is loop-guarded.
  - Fix: a composite FK `(building_id, superseded_by_id)`, and a row lock
    (`select … for update`) on both resolutions in `decideSupersession`.
- **N11 — L9 residual.** `app.settle_ai_call`
  (`20261217100100…:190-191`) and `app.audit` accept any job name. Restrict
  them to `release_reservations`/`poll_batches` and to the jobs that audit.
- **N12 — The headers on :8792 are unchanged and sound:** CSP with nonce and
  `strict-dynamic`, `frame-ancestors 'none'`, XFO, nosniff, COOP,
  Referrer-Policy, Permissions-Policy. `/api/demo/start` without a Turnstile
  token answers 403. No new log line in the diff carries text, e-mails or
  questions; the only one added is `demo.full`. The new keyset cursors
  (conversations, inbox) are decoded and validated, and a tampered cursor
  returns no rows.

## Final fix pass (2026-12-17)

Engineer's status for the re-check's findings. Applied to local Docker
only; Neon gets the migrations from `main` after green CI.

| ID | Status | Commit | Where / notes |
|---|---|---|---|
| N1 | fixed | `c8ebc9a`, `7e45e94` | An aborted draft (client stop or disconnect) settles at `DRAFT_SETTINGS.estimateMicroUsd` with stop `aborted`; the SSE pump runs under `after()` so the Worker keeps it to the end; `app.release_stale_ai_reservations` now settles a stale reservation at `reserved_micro_usd` (status `settled`, stop `stale`), never $0, and skips batch items still queued or submitted. Tests: `tests/security/budget-replay.test.ts` (N1 describe), `tests/db/documents.test.ts` (stale settles at the estimate). |
| N2 | fixed | `7e45e94` | `20261217300300_budget_scope_open_month`, `20261217300400_ai_budget_pools`: every building that is neither a demo copy, the template nor vouched for (`buildings.ai_trusted`, writable by the owner role only) reserves against a shared `open_month` pool of ¼ of the global month; the pool is stored on the call (`ai_calls.pool`) and settled from it. One account can now spend at most that pool, not the global month. **Operator step:** `update buildings set ai_trusted = true where id = …` for the real buildings the author vouches for (`docs/infra/cloudflare.md`). |
| N3 | fixed | `157928f` | Advisory transaction lock per user in `app.create_building` (`20261217300000`); `tests/qa/building-cap.test.ts` (QA-13). |
| N4 | fixed | `5d8f392` | `pendingTemplateSteps` runs as `reclaim_ingest`; `tests/integration/demo.test.ts` "lists the template's pending steps under the reclaim job". The remote template seed needs this commit. |
| N5 | no code (operator step) | — | Keying the per-account limit on e-mail plus IP would reopen L7 (one account, many IPs). The fix is Turnstile on preview, which is already an operator step before the preview is shared. |
| N6 | deferred | — | A per-IP active-copy cap needs an IP tag on `demo_copies`, a change to `app.clone_demo_building` and the start route; not small for this pass. Turnstile on preview (operator step) removes the scripted fill; recycling stays ≥ 30 minutes. Post-launch. |
| N7 | deferred | — | The sweep of `uploading` rows older than 1 h and of rejected objects belongs with the checksum-bound PUT (L1), which needs real R2 and the CORS change on preview. Demo prefixes are already purged after 24 h. |
| N8 | fixed | `7e45e94` | The pool is stored on the `ai_calls` row at reservation and settled from that column, so a copy purged mid-call (`building_id` set null) still frees its `demo_month` share; `tests/db/documents.test.ts` (N8). |
| N9 | deferred (info) | — | Residual column grants affect only the member's own conversation, budget or connection; recorded for the post-launch grant review. |
| N10 | deferred (info) | — | The app scopes the successor to the building and the acyclic trigger plus the loop-guarded reader cover the race; the composite FK is a post-launch migration. |
| N11 | partly fixed | `7e45e94` | `app.settle_ai_call` from job context answers only `release_reservations`; `tests/db/documents.test.ts` (N11). `app.audit` still accepts any job name: every job that audits would need listing, and audit rows carry ids and enums only. Post-launch. |
| N12 | — | — | Info, nothing to change. |

The design re-check's N-5 (a draft offering other units' unit-only
documents through the opt-in) is fixed in `1727300`: the opt-in widens
retrieval to board-only documents only; a canary in
`tests/security/unit-letters.test.ts` proves unit 12's letter never reaches
the sources or the model request of a draft for unit 7.

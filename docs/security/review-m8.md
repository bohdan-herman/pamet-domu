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

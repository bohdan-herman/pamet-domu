# 0011 — Background work in Queues and one Cron Trigger; polling instead of realtime; private demo copies

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

Document processing takes seconds to minutes. The UI needs progress, the
inbox needs unread counts. Supabase Realtime is out (author's decision). The
Cloudflare account is shared by three projects and Workers Free allows **5 Cron
Triggers per account** — slot 2 may use one. A public demo must survive
visitors who upload or edit things.

Facts (2026-12-08): Queues on Free — 10,000 operations/day, 128 KB messages,
15-minute consumer wall time, retries and DLQ; Workflows on Free — 10 ms CPU per
step, 3,000 steps/day; Durable Objects on Free — SQLite-backed only
([Queues](https://developers.cloudflare.com/queues/platform/limits/),
[Workflows](https://developers.cloudflare.com/workflows/reference/limits/),
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)).

## Decision

- **Queue `pamet-domu-ingest`** (+ `-dlq`), consumer = `queue()` of the main
  Worker; `max_batch_size` 5, `max_retries` 5, `max_concurrency` 5. Each step
  is one message; steps are claimed idempotently in `ingest_steps`.
- **Workflows not used** in the MVP: Queues + a step table already give
  retries and idempotency; Workflows would add a second orchestration model.
  Revisit if pipelines grow branches.
- **One Cron Trigger** `*/10 * * * *`, **production only**. `scheduled()`
  dispatches by time: batch polling and stale-reservation release every run;
  demo purge and stuck-step reclaim hourly; retention purge daily at 03:00 UTC.
  Preview runs the same jobs through an authenticated, rate-limited admin
  route used by CI.
- **No keep-alive**: Neon Free does not pause for inactivity (it only scales
  compute to zero).
- **No realtime infrastructure**: document status is polled every 2 s while
  processing (`ETag`, tiny JSON); inbox unread counts refresh on focus and
  every 60 s. Chat streams over SSE in its own request. A Durable Object
  per building for push is the documented upgrade path.
- **Private demo copies**: `POST /api/demo/start` (Turnstile + `RL_DEMO`)
  calls `app_private.clone_demo_building()` (security definer, job context
  only) that copies the template building's rows (documents, pages, chunks
  with embeddings, registers) into a new building with three persona users;
  R2 objects are shared read-only, never copied. Copies expire after 24 h; at
  most `DEMO_MAX_ACTIVE_COPIES` (default 40 ≈ 300 MB of Neon's 1 GB) exist at
  once; when full, the oldest copy is recycled.

## Consequences

- Good: zero always-on infrastructure; free-tier friendly; easy to map to SQS
  + EventBridge on AWS.
- Good: visitors can upload, edit and break things without affecting anyone.
- Bad: polling costs requests (≈ 30 per processed document) — negligible.
- Bad: progress is up to 2 s late; acceptable.

## As built (M2, written 2026-12-09, unverified until M8)

The `queue` and `scheduled` handlers in `worker.ts` hand each message or
tick to the app as an internal POST (`/api/internal/ingest`,
`/api/internal/jobs`) and map the answer: 2xx acknowledges, 429/5xx retries
after 30 s, other answers are logged and acknowledged (a malformed message
never retries). Status polling: 2 s with `ETag`/`304`, stopping when the
document leaves `uploaded`/`processing`.

## As built (M7, written 2026-12-15, unverified until M8)

- **Clone:** `app.clone_demo_building()`, not `app_private`: the catalog
  test (ADR 0004) lets app_user execute only functions in `app`, and every
  job function checks `app.current_actor_kind() = 'job'`; internal helpers
  (`app_private.demo_id`, `demo_citations`, `require_job`) have no grants.
  Ids in a copy are `md5(copy id || source id)::uuid`, so every reference
  remaps without temp tables. Not copied, by design: invites, audit log,
  AI ledger and budgets, batch items, conversations, MCP connections. The
  cap is kept inside the clone (oldest copies marked expired under an
  advisory lock); the start route purges them after the response.
- **Persona users:** Better Auth users without a password or account row;
  the only way to act as one is the server-only `demoSignIn` endpoint of a
  small plugin, called by the start route and the switch action after their
  own authorisation (persona of the same copy, towards one of its
  personas). Expired copies are refused by `requireMember` before the purge.
- **Schedule:** one dispatcher (`dueJobs`): every tick releases stale
  reservations and polls batches; the first tick of an hour reclaims stuck
  steps, purges demo copies (users → the copy's own R2 prefix → building)
  and prunes OAuth clients; 03:00 UTC purges ledger rows older than 180
  days. Preview: `POST /api/admin/jobs`, bearer `ADMIN_JOBS_TOKEN`,
  `RL_ADMIN` (6/min).
- **Template:** `buildings.is_demo_template` (at most one), seeded by
  `pnpm seed:demo`; the remote run is an operator step.

## Links

- https://developers.cloudflare.com/queues/configuration/dead-letter-queues/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://neon.com/docs/introduction/plans

# Paměť domu — architecture

> Stage: ARCHITECT · Date: 2026-12-08 · Status: accepted (2026-12-08).
> Read with [`01-brief.md`](01-brief.md), the ADRs in [`adr/`](adr/), the
> [threat model](security/threat-model.md), the
> [Cloudflare plan](infra/cloudflare.md) and the [roadmap](03-roadmap.md).
> Platform facts were checked against official docs on 2026-12-08; links are
> inline. Anything marked **verify** must be confirmed by a spike in the
> milestone named next to it.

## 0. Summary

1. **One Cloudflare Worker** runs the Next.js 16 app through OpenNext and also
   exports the queue consumer and the cron handler; the MCP endpoint and the
   OAuth authorization server live in the same app ([ADR 0001](adr/0001-hosting-nextjs-on-workers-opennext.md)).
2. **Neon Postgres** (Frankfurt) through **Hyperdrive** with **Prisma 7**; files
   in **R2**; embeddings from **Workers AI** (`bge-m3`) stored in **pgvector**;
   Claude through **AI Gateway** ([ADR 0003](adr/0003-database-neon-prisma-hyperdrive.md),
   [0007](adr/0007-file-storage-r2.md), [0009](adr/0009-retrieval-and-embeddings.md),
   [0008](adr/0008-ai-integration.md)).
3. **Permissions are enforced twice**: in the application (DAL checks) and in
   Postgres (RLS on every table, a login role without `BYPASSRLS`, and a
   **signed per-transaction context** that SQL injection cannot forge). Retrieval
   for chat, search, drafted replies and MCP runs *under* RLS, so the model is
   never handed a passage the asker may not see ([ADR 0004](adr/0004-authorization-and-rls.md)).
4. **Extraction is two-pass**: structured output where every field carries a
   verbatim quote and page → deterministic verification in code → a
   citations-enabled re-check for the rest → human review by the board.
5. **Cost and abuse controls** are part of the design: an atomic budget
   reservation per call, rate limits, no tools in the chat model, cheap models
   for bulk work where the eval allows, prompt caching and the Batch API for
   bulk import.

## 1. Verified platform facts this design relies on

| Fact | Value (2026-12-08) | Source |
|---|---|---|
| Workers CPU per invocation | Free 10 ms; Paid 30 s default, up to 5 min; I/O wait does not count | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Workers Free daily requests / Cron Triggers | 100,000 per day / 5 per account | same |
| Worker size | 64 MiB uncompressed on both plans (changelog 2026-09-04; OpenNext docs still say 3/10 MiB) | same |
| Queues on Free | yes, 10,000 operations/day (~3 per message); 128 KB message; 15 min consumer wall time; DLQ supported | [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), [limits](https://developers.cloudflare.com/queues/platform/limits/) |
| Hyperdrive on Free | yes, 100,000 queries/day, ~20 origin connections, 10 configs; transaction-mode pooling; **query cache on by default, not invalidated by writes** | [Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/), [caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/) |
| Hyperdrive + Neon | use Neon's **direct** connection string; `pg` ≥ 8.16.3 | [Neon guide](https://neon.com/docs/guides/cloudflare-hyperdrive) |
| Neon Free | 1 GB/project, 100 CU-h/project/month, scale to zero after 5 min, **no pause for inactivity**, 10 branches, Frankfurt available | [Neon plans](https://neon.com/docs/introduction/plans) |
| pgvector on Neon | 0.8.7, HNSW ≤ 2,000 dims; `unaccent`, `pg_trgm` available; no Czech text-search dictionary | [Neon extensions](https://neon.com/docs/extensions/pg-extensions) |
| Prisma | 7.10.x stable, **Prisma 8 is an RC** (pin `^7`); `prisma-client` generator, `runtime = "workerd"`; driver adapter required; `PrismaNeonHttp` rejects transactions | [Prisma release status](https://www.prisma.io/docs/orm/release-status?view=full), [Workers guide](https://www.prisma.io/docs/guides/v7/deployment/cloudflare-workers) |
| OpenNext | `@opennextjs/cloudflare` 1.20.20; Next `>=16.4.5`; custom worker entry can add handlers; `proxy.ts` (Node middleware) only experimental | [OpenNext](https://opennext.js.org/cloudflare), [custom worker](https://opennext.js.org/cloudflare/howtos/custom-worker), [Next proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy) |
| R2 Free | 10 GB-month, 1 M class A, 10 M class B ops, free egress; presigned URLs 1 s–7 days, S3 domain only | [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) |
| Workers AI | 10,000 neurons/day free; `bge-m3` multilingual, $0.0118 per M tokens (≈ 9 M tokens/day free); 1,024-dim dense vectors | [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [bge-m3](https://developers.cloudflare.com/workers-ai/models/bge-m3/), [model card](https://huggingface.co/BAAI/bge-m3) |
| AI Gateway | free analytics, caching, rate limiting; Anthropic via `…/{account}/{gateway}/anthropic`; `cf-aig-collect-log-payload: false` skips bodies | [Anthropic provider](https://developers.cloudflare.com/ai-gateway/usage/providers/anthropic/), [logging](https://developers.cloudflare.com/ai-gateway/observability/logging/) |
| Smart Placement | all plans; placement hint `aws:eu-central-1` | [Placement](https://developers.cloudflare.com/workers/configuration/placement/) |
| Claude citations vs structured outputs | **incompatible**: citations on any `document` or `search_result` block + `output_config.format` → 400 | [Citations](https://platform.claude.com/docs/en/build-with-claude/citations) |
| `search_result` blocks | allowed directly in a user message; citations are all-or-nothing per request; location `search_result_location` with block indices | [Search results](https://platform.claude.com/docs/en/build-with-claude/search-results) |
| API version `2026-10-21` | a `text` block with non-empty `citations` inside a **user** message → 400; sampling params rejected | `claude-api` skill, API version migration guide |
| Models | `claude-opus-5-5` $4/$20 per M (cache read $0.20); `claude-sonnet-5-5` $2/$10; `claude-haiku-5-5` $0.10/$0.50 (≤ 100 K prompt); Opus 5.5 effort default `medium`, thinking cannot be disabled, forced `tool_choice` → 400 | [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| MCP | spec **2026-07-28** (stateless, no sessions); Claude connectors follow the 2025-03-26/06-18/11-25 auth specs; CIMD preferred, DCR deprecated but still used as fallback | [MCP spec](https://modelcontextprotocol.io/specification/2026-07-28/changelog), [Claude connector auth](https://claude.com/docs/connectors/building/authentication) |
| Better Auth | 1.7 on Workers; Prisma adapter supports Prisma 7 only; `@better-auth/mcp` is the OAuth 2.1 server (RFC 8414, 9728, PKCE S256, CIMD, optional DCR) | [Cloudflare guide](https://better-auth.com/docs/guides/cloudflare), [MCP plugin](https://better-auth.com/docs/plugins/mcp) |

## 2. Context

```mermaid
flowchart LR
  board["Board member<br/>(laptop, phone)"]
  owner["Owner<br/>(phone)"]
  visitor["Demo visitor"]
  ext["Owner's own Claude.ai /<br/>ChatGPT (MCP client)"]
  subgraph PD["Paměť domu"]
    app["Web app + API + MCP"]
  end
  claude["Claude API<br/>(Anthropic)"]
  cf["Cloudflare platform<br/>(Workers, R2, Queues, AI)"]
  neon["Neon Postgres<br/>(Frankfurt)"]

  board -- "upload, review, inbox, ask" --> app
  owner -- "ask, read, request" --> app
  visitor -- "private demo copy" --> app
  ext -- "OAuth 2.1 + MCP tools" --> app
  app -- "classify, extract, answer" --> claude
  app --- cf
  app -- "SQL under RLS" --> neon
```

## 3. Containers and runtime topology

```mermaid
flowchart TB
  subgraph Browser
    ui["Next.js client components<br/>pdf.js viewer (lazy)"]
  end
  subgraph CF["Cloudflare (placement hint aws:eu-central-1)"]
    subgraph W["Worker pamet-domu (custom entry worker.ts)"]
      fetch["fetch → OpenNext handler<br/>RSC pages, server actions,<br/>/api/*, /mcp, /.well-known/*"]
      queue["queue() → ingest consumer"]
      cron["scheduled() → maintenance"]
    end
    hd["Hyperdrive<br/>HYPERDRIVE_APP (app_user)<br/>HYPERDRIVE_AUTH (auth_svc)<br/>cache disabled"]
    q[("Queue pamet-domu-ingest<br/>+ DLQ")]
    r2[("R2 bucket pamet-domu-docs<br/>private")]
    wai["Workers AI<br/>@cf/baai/bge-m3"]
    gw["AI Gateway pamet-domu<br/>(authenticated, logs w/o payloads)"]
    rl["Rate Limiting bindings"]
    ts["Turnstile"]
  end
  subgraph Neon["Neon Postgres 17 (aws-eu-central-1)"]
    pg[("public schema<br/>RLS forced on every table<br/>pgvector · unaccent · pg_trgm · pgcrypto")]
  end
  anth["Claude API"]

  ui -- "HTTPS" --> fetch
  ui -- "presigned PUT (10 min)" --> r2
  fetch --> hd --> pg
  queue --> hd
  cron --> hd
  fetch -- "send" --> q -- "batch" --> queue
  fetch -- "get (Range) after RLS check" --> r2
  queue -- "get" --> r2
  fetch --> wai
  queue --> wai
  fetch --> gw --> anth
  queue --> gw
  cron -- "batch polling" --> gw
  fetch --> rl
  fetch --> ts
```

- **One Worker, three entry points.** `worker.ts` re-exports the OpenNext
  `fetch` handler and adds `queue()` and `scheduled()` (documented pattern:
  [custom worker](https://opennext.js.org/cloudflare/howtos/custom-worker);
  `queue()` is not named in that page → **verify in M0**, fallback: a second
  small Worker that imports the same `src/server` modules).
- **No long work in a request.** Text extraction, classification, embedding and
  extraction run in the queue consumer (15 min wall time per batch). Chat is
  the only model call inside a request, and it streams.
- **Placement.** `placement.region = "aws:eu-central-1"` puts request
  execution next to Neon, so the 3–6 round-trips per request stay sub-ms to
  low-ms. Static assets are still served from the nearest location.
- **Two database connections**, both through Hyperdrive with caching disabled:
  `app_user` for everything domain-related, `auth_svc` only for the auth
  library (section 7.3). Preview uses Neon's pooled URL directly instead of
  Hyperdrive to save Hyperdrive configs on a shared account
  ([`infra/cloudflare.md`](infra/cloudflare.md)).

## 4. Module boundaries and folder layout

Feature-based UI; one data access layer; platform adapters behind interfaces so
the domain does not import Cloudflare APIs directly.

```
worker.ts                      # custom entry: fetch (OpenNext) + queue + scheduled
open-next.config.ts
next.config.ts
wrangler.jsonc
prisma/
  schema.prisma                # Prisma 7, prisma-client generator, runtime workerd
  migrations/                  # Prisma Migrate owns DDL; RLS SQL lives here too (ADR 0005)
prisma.config.ts               # direct (owner) URL for migrate only
db/
  rls.sql                      # draft of roles, policies, functions → split into migrations in M1
seed-corpus/                   # bible.md, manifest.json, source/*.html, pdf/*.pdf
src/
  app/
    [locale]/
      (marketing)/             # landing, demo start, legal pages
      (auth)/                  # sign-in, sign-up, invite/[code], oauth/consent
      (app)/b/[buildingId]/
        page.tsx               # home: due soon, latest decisions, ask box
        ask/[[...conversationId]]/
        documents/ documents/[documentId]/
        registers/{resolutions,contracts,inspections}/
        deadlines/
        inbox/ inbox/[requestId]/
        review/                # board only
        settings/{members,units,invites,connections,usage}/
    api/
      auth/[...all]/route.ts   # Better Auth (sessions + OAuth 2.1 AS)
      chat/route.ts            # SSE
      documents/[id]/status/route.ts
      documents/[id]/file/route.ts
      demo/start/route.ts
      health/route.ts
    mcp/route.ts               # MCP Streamable HTTP endpoint (POST; GET/DELETE → 405)
    .well-known/
      oauth-protected-resource/[[...path]]/route.ts
      oauth-authorization-server/route.ts
  features/                    # UI + server actions per feature; no Prisma imports here
    ask/ documents/ review/ registers/ deadlines/ inbox/ members/ connections/ usage/ demo/
      components/  actions.ts  schemas.ts (zod)  queries.ts (calls src/server/dal)
  server/                      # server-only ("server-only" import guard)
    platform/                  # env.ts (zod-validated bindings), logger.ts, ratelimit.ts,
                               # turnstile.ts, ids.ts, clock.ts
    db/                        # prisma.ts (client per request), rls.ts (withUser/withJob,
                               # signed context), errors.ts
    dal/                       # the ONLY place that touches Prisma: buildings.ts, members.ts,
                               # documents.ts, chunks.ts, registers.ts, obligations.ts,
                               # conversations.ts, requests.ts, usage.ts, audit.ts
    auth/                      # better-auth.ts, viewer.ts (getViewer), guards.ts
    storage/                   # r2.ts (presign PUT, Range GET, delete) — S3 API via aws4fetch
    ai/
      client.ts                # Anthropic SDK via AI Gateway, fallbacks, timeouts
      models.ts                # purpose → model + effort + max_tokens (env-overridable)
      budget.ts                # reserve / settle / release (atomic SQL)
      prompts/                 # versioned prompt files: chat.v1.ts, classify.v1.ts, ...
      schemas/                 # zod + JSON Schema per document family
      verify/                  # normalise.ts, locate.ts, values.ts (CZ numbers, dates)
    retrieval/                 # embed.ts (Workers AI adapter + fake), hybrid.ts (SQL), lens.ts
    ingest/                    # pipeline.ts (state machine), steps/*.ts, consumer.ts, batch.ts
    chat/                      # assemble.ts (search_result blocks), stream.ts, citations.ts
    inbox/                     # draft-reply.ts
    mcp/                       # server.ts (tool registry), tools/*.ts, token.ts, origin.ts
    jobs/                      # scheduled.ts (dispatch by minute), demo.ts, purge.ts
  styles/
    tokens.css                 # owned by design-director
    globals.css
  i18n/                        # messages/cs.json, messages/en.json, config.ts
tests/
  unit/  db/ (policy matrix, real Postgres)  integration/  e2e/ (Playwright)
  evals/ (qa, extraction, injection)  security/ (canary suite)  load/ (k6)
```

Rules:
- `features/*` may import `server/dal`, `server/auth`, `server/ai` through
  narrow functions; it never imports Prisma or raw bindings.
- Every DAL function takes a `Viewer` (or a `JobContext`) and runs inside
  `withUser()` / `withJob()`; there is no DAL function without a context.
- `server/platform/env.ts` is the only module that reads `getCloudflareContext()`.
- Prompts are versioned files; the version is stored on every `ai_calls` row.

## 5. Data model

Full draft: [`prisma/schema.prisma`](../prisma/schema.prisma), policies and
functions: [`db/rls.sql`](../db/rls.sql).

```mermaid
erDiagram
  auth_users ||--|| profiles : "id = id"
  auth_users ||--o{ auth_sessions : has
  auth_users ||--o{ auth_accounts : has
  auth_users ||--o{ memberships : "is member"
  buildings ||--o{ memberships : has
  buildings ||--o{ units : has
  memberships ||--o{ unit_owners : owns
  units ||--o{ unit_owners : "owned by"
  buildings ||--o{ invites : issues
  buildings ||--o{ documents : stores
  units |o--o{ documents : "unit-only letters"
  documents ||--o{ document_pages : has
  documents ||--o{ chunks : "split into"
  documents ||--o{ ingest_steps : "processed by"
  documents ||--o{ extracted_fields : yields
  documents ||--o{ resolutions : records
  documents ||--o{ contracts : records
  documents ||--o{ inspections : records
  resolutions |o--o| resolutions : supersedes
  buildings ||--o{ obligations : tracks
  inspections |o--o{ obligations : creates
  contracts |o--o{ obligations : creates
  auth_users ||--o{ conversations : owns
  conversations ||--o{ messages : contains
  buildings ||--o{ requests : receives
  requests ||--o{ request_messages : thread
  requests ||--o{ request_reads : "read state"
  buildings ||--o{ announcements : publishes
  buildings ||--o{ ai_calls : "spends"
  buildings ||--o{ budget_counters : limits
  auth_users ||--o{ mcp_connections : grants
  buildings ||--o{ mcp_connections : "scoped to"
  buildings ||--o{ audit_log : records
```

Conventions (all tables): UUID primary keys from `gen_random_uuid()`;
`created_at` / `updated_at` as `timestamptz` (a trigger maintains `updated_at`
for raw-SQL writes); `building_id` on every domain row (the tenant column);
money as `bigint` minor units (CZK haléře, AI cost in micro-USD); unit shares
as exact integer fractions, vote tallies as `numeric(12,9)` fractions of all
votes; closed sets as Postgres enums.

**Denormalised visibility.** `document_pages`, `chunks`, `extracted_fields`,
`resolutions`, `contracts`, `inspections` copy `building_id`, `visibility`,
`unit_id` and `published` from their document. A trigger on `documents`
propagates changes in the same transaction. Policies then evaluate a row's own
columns — no join per row on the hot retrieval path.

**Query patterns and their indexes** (all present in the schema draft):

| Pattern | Index |
|---|---|
| Hybrid retrieval in one building | `chunks (building_id)`, GIN `chunks (tsv)`; vectors scanned exactly within the building (ADR 0009) |
| Drive: documents by building, newest first, keyset | `documents (building_id, created_at desc, id)` partial `where deleted_at is null` |
| Drive filter by type | `documents (building_id, doc_type, document_date desc)` |
| Duplicate upload | unique `documents (building_id, file_sha256)` where not deleted |
| Review queue | `extracted_fields (building_id, review_status, created_at)` |
| Deadlines due soon | `obligations (building_id, status, due_on)` |
| Resolutions by topic, current first | `resolutions (building_id, topic, meeting_date desc)` |
| Conversations list | `conversations (user_id, building_id, last_message_at desc)` |
| Inbox | `requests (building_id, status, last_activity_at desc)`; `request_reads (user_id, request_id)` |
| Membership lookups inside RLS helpers | unique `memberships (building_id, user_id)`, `memberships (user_id) where status = 'active'` |
| Usage by building and day | `ai_calls (building_id, created_at)`, `ai_calls (user_id, created_at)` |

## 6. Roles, permissions and where they are enforced

### 6.1 Permission matrix (MVP)

| Capability | Board | Owner | Owner of the unit | Visitor (no membership) |
|---|---|---|---|---|
| See building, unit labels | ✓ | ✓ | ✓ | — |
| See members' names and e-mails | ✓ | own only | own only | — |
| Upload, edit, publish, delete documents | ✓ | — | — | — |
| Read `board` documents (and their pages, chunks, fields, register rows) | ✓ | — | — | — |
| Read `owners` documents once published | ✓ | ✓ | ✓ | — |
| Read `unit` documents once published | ✓ | — | ✓ (that unit) | — |
| Review queue, confirm fields, supersession | ✓ | — | — | — |
| Contracts register | ✓ | — | — | — |
| Resolutions and inspections registers | ✓ (all) | rows from visible docs | rows from visible docs | — |
| Deadlines | ✓ (all) | `visibility = owners` | same | — |
| Ask (chat) — retrieval set | all building docs | visible docs | visible docs + unit docs | — |
| Own conversations | ✓ | ✓ | ✓ | — |
| Others' conversations | **—** (private) | — | — | — |
| Create request | ✓ | ✓ | ✓ | — |
| Read request thread | ✓ (all) | own | own | — |
| Reply / draft reply / change status | ✓ | reply to own | reply to own | — |
| Announcements | write + read | read published | read published | — |
| Invites, roles | ✓ | — | — | redeem with code |
| MCP connection | ✓ | ✓ | ✓ | — |
| Usage | building + own | own | own | — |

### 6.2 Enforcement layers

```mermaid
flowchart LR
  req["Request<br/>(cookie session or MCP bearer)"] --> authn["AuthN<br/>Better Auth session /<br/>JWT: iss, aud, exp, scope"]
  authn --> viewer["Viewer = {userId, buildingId,<br/>role (loaded live), units, scopes}"]
  viewer --> app["App layer guard<br/>(DAL: requireBoard, requireMember,<br/>zod input, rate limit, budget)"]
  app --> tx["withUser(viewer):<br/>BEGIN, set_config('app.ctx', signed, true)"]
  tx --> rls["Postgres RLS<br/>(policies read only app.ctx<br/>via security-definer helpers)"]
  rls --> data[("rows the viewer may see")]
```

- **Layer 1 — application.** Every server action, route handler and MCP tool
  resolves a `Viewer`, validates input with zod, checks the role it needs and
  calls the DAL. Errors are generic (`not_found`, not "forbidden") to avoid
  existence leaks.
- **Layer 2 — database.** The runtime role `app_user` is not a table owner,
  has no `BYPASSRLS`, and every table has `FORCE ROW LEVEL SECURITY`. Policies
  never trust a role claim from the app: they read only the *user id* from a
  signed context and look up membership and role in the database. A bug in
  layer 1 therefore cannot widen access.
- **Signed context.** `app.ctx` = `base64url(payload).hex(hmac_sha256(key,
  payload))`, payload `{uid | job, exp, rid}`. `app.current_user_id()` (a
  `security definer` function with an empty `search_path`) verifies the HMAC
  with a key stored in a table `app_user` cannot read and rejects expired
  contexts. Without the key (a Worker secret), SQL injection cannot become
  another user. Cost: one HMAC per statement (evaluated once via an initPlan).
- **What never uses privileged credentials.** The Neon owner role is used only
  by Prisma Migrate (local and CI). No request path, queue consumer, cron job
  or MCP tool connects as the owner; there is no service-role-style key in the
  Worker. Jobs run as `app_user` with a signed `job` context and can do only
  what a handful of `security definer` maintenance functions allow.
- **Files.** R2 objects are private. Downloads go through
  `/api/documents/:id/file`, which reads the `documents` row under RLS (no row
  → 404) and then streams the object with Range support. Uploads use a
  presigned PUT for one key, one content type, 10 minutes.

### 6.3 Database roles

| Role | Login | Used by | Privileges |
|---|---|---|---|
| `neondb_owner` | yes | Prisma Migrate only (local, CI deploy job) | owns all objects |
| `app_user` | yes (via `HYPERDRIVE_APP`) | all domain reads/writes, queue consumer, cron | DML on domain tables, RLS forced; `EXECUTE` on helper and maintenance functions; **no access** to `auth_*` tables or `app_private` |
| `auth_svc` | yes (via `HYPERDRIVE_AUTH`) | Better Auth only | DML on `auth_*` tables; `INSERT, UPDATE` on `profiles`; nothing else |

The retrieval connection physically cannot read password hashes, sessions or
OAuth tokens, even under SQL injection.

## 7. Key flows

### 7.1 Upload and ingestion

```mermaid
sequenceDiagram
  autonumber
  actor B as Board member
  participant W as Worker (server actions)
  participant DB as Postgres (app_user, RLS)
  participant R2 as R2
  participant Q as Queue ingest
  participant C as Consumer (queue())
  participant AI as Workers AI
  participant CL as Claude (via AI Gateway)

  B->>W: createUpload({buildingId, fileName, size, sha256, visibility})
  W->>DB: insert documents(status=uploading) [policy: board only]
  W-->>B: presigned PUT (10 min, exact key + content-type)
  B->>R2: PUT file
  B->>W: confirmUpload({documentId})
  W->>R2: head + first 1 KB (%PDF-, size ≤ 20 MB)
  W->>DB: status=uploaded, insert ingest_steps(text)
  W->>Q: send {documentId, step:"text", runId}
  Q->>C: batch
  C->>DB: claim step (insert … on conflict do nothing)
  C->>R2: get object
  C->>C: per-page text (unpdf) — or AI transcription for scanned pages
  C->>DB: document_pages, next step
  C->>CL: classify (first pages, structured output)
  C->>C: chunk by article / resolution / paragraph
  C->>AI: embed chunks (bge-m3, batched)
  C->>DB: chunks + halfvec embeddings + tsv
  C->>CL: extract (family schema, structured output, quote+page per field)
  C->>C: deterministic verification
  C->>CL: re-check unverified fields (citations on, no structured output)
  C->>DB: extracted_fields, register rows, obligations, status=review
  B->>W: poll /api/documents/:id/status (2 s while processing)
```

Each step is a separate queue message, claimed idempotently in `ingest_steps`
(unique `document_id, content_version, step`). A retried message whose step is
`done` is acknowledged without work; a step `running` for more than 15 minutes
is reclaimable. After `max_retries` the message lands in the DLQ and the
document shows `failed` with a retry button. Steps are small on purpose: each
stays far below the CPU limit of its plan (ADR 0002).

**Text layer.** Primary: `unpdf` (serverless pdf.js build,
[repo](https://github.com/unjs/unpdf)) extracts text per page in the consumer —
this needs Workers Paid CPU. Fallback and scanned pages: page-by-page
transcription with `claude-haiku-5-5` (structured output `{pages:[{page,
text}]}`), stored with `text_source = ai_transcription` and shown with a badge.
Both paths produce the same `document_pages`.

*As built (M2, written 2026-12-09, unverified until M8):* the consumer in
`worker.ts` does not run the steps itself: it POSTs each message to
`/api/internal/ingest` on the same Worker's Next.js handler (an HMAC token
derived from `BETTER_AUTH_SECRET`; the edge wrapper answers 404 to any
outside request for `/api/internal/*`), and the cron handler does the same
with `/api/internal/jobs` (release stale reservations, re-send stuck steps).
One copy of Prisma, unpdf and the Claude SDK lives in the app bundle. A
step's result, its `done` and the next step's `pending` row commit in one
transaction; the message is sent after the commit, and a lost send is
re-sent by the reclaim job. The claim is `insert … on conflict do update …
where pending, or running with an expired 15-minute lease`, at most 5
attempts. The text step recomputes the SHA-256 and compares size and hash
with the declared ones. Locally (`R2_UPLOAD_MODE=worker`) the browser PUTs
the file to `/api/b/:building/documents/:id/upload` instead of R2 (Miniflare
has no S3 endpoint); confirm and everything after are the same. Extraction
(`extract` … `derive`) arrives with M4; until then `chunk_embed` sets
`review`.

### 7.2 Verified extraction (two passes)

```mermaid
sequenceDiagram
  autonumber
  participant C as Consumer
  participant CL as Claude
  participant V as Verifier (code)
  participant DB as Postgres

  C->>CL: Pass 1 — structured output (output_config.format = family schema)<br/>input: page texts as page-tagged blocks, every field = (value, quote, page)
  CL-->>C: JSON (schema-valid)
  loop each field
    C->>V: locate(quote, page) in normalised page text
    V-->>C: exact | normalised | relocated(page±k) | not found
    C->>V: valueInQuote(value, quote) — CZ numbers, dates, money, shares
  end
  C->>DB: fields with verification + char offsets
  alt some fields unverified
    C->>CL: Pass 2 — citations on, NO output_config<br/>document = custom content, one block per page paragraph (cached prefix)<br/>"State the value of <field> and cite it"
    CL-->>C: text + content_block_location citations
    C->>V: valueInQuote(value, cited_text)
    C->>DB: verified_by_citation or stays unverified
  end
  C->>DB: proposals: register rows, obligations, supersession links (review_status = pending)
```

- Pass 1 cannot use citations because citations and `output_config.format`
  cannot be combined in one request (returns 400 —
  [Citations docs](https://platform.claude.com/docs/en/build-with-claude/citations)).
  Asking for verbatim quotes inside the schema and checking them in code gives
  structure *and* evidence.
- **Normalisation** for matching: Unicode NFC, unify quotes and dashes, remove
  soft hyphens and line-break hyphenation, collapse whitespace, keep
  diacritics and case for exact, then case-fold for normalised. An index map
  converts normalised offsets back to original offsets for highlighting.
- **Value-in-quote checks** catch the failure "right quote, wrong value":
  `1 250 000 Kč`, `1.250.000,- Kč`, `14. 6. 2021`, `14. června 2021`, `25/48`
  are parsed deterministically and compared with the field value.
- Pass 2 uses our own page text as a *custom content* document, so
  `cited_text` is our text and the location maps straight to a page and
  offsets. The document prefix is cached, so each extra field costs a few
  hundred tokens.
- **Human review** is the last gate: owners see register rows only from
  published documents, and every field shows its badge.

*As built (M4, written 2026-12-14, unverified until M8):* the chain is
`extract` (pass 1 and the verifier in one step) → `recheck` (pass 2, only
for unverified fields, ≤ 12 per document, one request per field) →
`derive` (register rows and deadlines, pure, re-run by every review
action). Pass 2 blocks are paragraphs, not pages, so a citation points at a
few lines. With Claude off the seed corpus's gold labels stand in for
pass 1. Bylaws and house rules are not extracted. Details and the other
differences: ADR 0008 "As built (M4)" and the roadmap's M4 note.

### 7.3 Ask — permission-aware retrieval and streaming answer

```mermaid
sequenceDiagram
  autonumber
  actor O as Owner
  participant W as Worker /api/chat
  participant RL as Rate limit + budget
  participant AI as Workers AI
  participant DB as Postgres (app_user, RLS)
  participant GW as AI Gateway
  participant CL as Claude

  O->>W: POST {buildingId, conversationId?, text, idempotencyKey}
  W->>W: session → Viewer (membership loaded live)
  W->>RL: RL_CHAT.limit(userId), reserve(estimate) — atomic UPDATE
  W->>AI: embed(question)
  W->>DB: tx1: set signed ctx, hybrid search (FTS + vector, RRF) → top 8
  Note over DB: RLS removes every chunk the viewer may not see<br/>before ranking — board-only text never leaves the database
  alt nothing above relevance threshold
    W-->>O: SSE not_found + "Ask the board" (no model call, reservation released)
  else
    W->>GW: messages.stream(system v1, history, user: [search_result × n, question])<br/>citations on, effort per route, max_tokens 1,200
    GW->>CL: forward (logs without payloads)
    CL-->>W: text deltas + citations (search_result_location)
    W-->>O: SSE delta / citation / done
    W->>DB: tx2: insert messages (citations → chunk ids), settle ai_calls, release rest
  end
```

- No transaction is held open while the model streams (tx1 → stream → tx2).
- The chat model gets **no tools**. It can only see what retrieval passed in,
  and retrieval runs under RLS. Prompt injection cannot make it fetch more.
- `search_result.source` is an internal URI (`pd://chunk/<uuid>`), mapped back
  to chunk, document, page and offsets for the citation chips.
- The *permission lens* (board and demo only) lists the retrieved passages
  with their visibility labels; it makes the database guarantee visible in the
  demo.
- Output is rendered as restricted Markdown: no raw HTML, no images, links only
  to the app's own origin (blocks the image-URL exfiltration trick).
- Multi-turn: previous assistant turns are sent back unchanged (their
  citations stay in assistant messages, which API `2026-10-21` allows); a
  conversation is capped at 12 turns, then a new one is suggested.

### 7.4 MCP connection and tool call

```mermaid
sequenceDiagram
  autonumber
  participant M as Claude.ai / ChatGPT
  participant W as Worker /mcp
  participant AS as Better Auth (OAuth 2.1 AS)
  actor U as Member (browser)
  participant DB as Postgres

  M->>W: POST /mcp (no token)
  W-->>M: 401 WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp", scope="documents:read"
  M->>W: GET protected resource metadata → authorization_servers[0]
  M->>AS: GET /.well-known/oauth-authorization-server (CIMD supported, DCR fallback)
  M->>AS: /authorize (PKCE S256, resource=https://…/mcp, client_id = metadata URL)
  AS->>U: sign in (our page) → consent: choose building, scopes
  U-->>AS: approve
  AS-->>M: code → /token → access JWT (aud = MCP URL, 1 h) + rotating refresh
  M->>W: POST /mcp tools/call search {query} (Bearer JWT)
  W->>W: verify iss, aud, exp, scope, load mcp_connections (building) and membership (live)
  W->>DB: withUser(viewer) → same DAL + RLS as the web app
  W-->>M: structuredContent {results:[{id,title,url}]} + text
```

Details and tool list: section 9.4 and [ADR 0010](adr/0010-mcp-server-and-oauth.md).

## 8. AI design (summary — details in [ADR 0008](adr/0008-ai-integration.md))

| Purpose | Model (default → proposed) | Request shape | Effort / max_tokens | Notes |
|---|---|---|---|---|
| Classify document | `claude-opus-5-5` → **`claude-haiku-5-5`** | structured output | low / 600 | first 2 pages only |
| Transcribe scanned page | `claude-opus-5-5` → **`claude-haiku-5-5`** | PDF page + structured output | low / 3,000 | fallback text layer |
| Extract fields (pass 1) | `claude-opus-5-5` → **`claude-sonnet-5-5` if the eval holds** | structured output | medium / 8,000 | Batch API for bulk import (−50 %) |
| Re-check field (pass 2) | `claude-opus-5-5` → `claude-sonnet-5-5` | citations on custom content, cached prefix | low / 400 | one request per unverified field |
| Answer (chat) | **`claude-opus-5-5`** | `search_result` blocks, citations, streaming | medium / 1,200 | no tools |
| Draft reply (inbox) | **`claude-opus-5-5`** | same as chat, board retrieval set | medium / 1,500 | never auto-sent |

The routing above was confirmed at the architecture gate (2026-12-08):
Haiku for classification and transcription, Opus for chat and drafted
replies; extraction moves to Sonnet only if the M4 evaluation shows no
quality loss, otherwise it stays on `claude-opus-5-5`. Model ids are env
vars, so the switch is configuration, not code. Every request sets the
`server-side-fallback-2026-07-01` beta with `fallbacks: "default"` for refusals
on Opus 5.5 / Sonnet 5.5, and checks `stop_reason` before reading content.

**Cost per unit (list prices, before caching):**

| Unit | Opus 5.5 | With proposed routing |
|---|---|---|
| Chat answer (~7 K in, ~1 K out incl. thinking) | ≈ $0.048 | same (Opus) |
| Classify a document (~2 K in, 200 out) | ≈ $0.012 | ≈ $0.0003 (Haiku) |
| Extract a 6-page document (~6 K in, 1.5 K out) | ≈ $0.054 | ≈ $0.027 (Sonnet), ≈ $0.014 in batch |
| Seed corpus of ~50 documents end to end | ≈ $3.5 | ≈ $1.2 |

**Budgets.** `budget_counters` rows per (building, month) and per (user, day).
Before a call: `UPDATE budget_counters SET reserved = reserved + $est WHERE …
AND spent + reserved + $est <= limit RETURNING id` — one statement, atomic under
concurrency, no locks held across the model call. After the call: settle with
`usage` from the response; a cron job releases reservations older than 10
minutes. Defaults: owner $0.30/day, board $1/day, building $5/month, global
`AI_GLOBAL_MONTHLY_LIMIT_USD` $20, plus a spend limit on the Anthropic Console
workspace as the last backstop.

## 9. API surface

All inputs are validated with zod at the boundary; outputs are typed DTOs (no
Prisma objects leak to the client). Errors use one shape:
`{ ok: false, code: "not_found" | "forbidden" | "invalid" | "rate_limited" | "over_budget" | "conflict", message }`.

### 9.1 Server actions (sketch)

```ts
// features/documents/schemas.ts
export const Visibility = z.enum(["board", "owners", "unit"]);
export const CreateUpload = z.object({
  buildingId: z.uuid(),
  fileName: z.string().min(1).max(200),
  contentType: z.literal("application/pdf"),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  visibility: Visibility,
  unitId: z.uuid().optional(),
}).refine(v => (v.visibility === "unit") === Boolean(v.unitId));
export const ConfirmUpload = z.object({ documentId: z.uuid() });
export const SetVisibility = z.object({ documentId: z.uuid(), visibility: Visibility, unitId: z.uuid().optional() });
export const Publish = z.object({ documentId: z.uuid(), published: z.boolean() });

// features/review/schemas.ts
export const ReviewField = z.object({
  fieldId: z.uuid(),
  action: z.enum(["confirm", "reject", "edit"]),
  value: z.json().optional(),          // required when action = edit
});
export const ConfirmSupersession = z.object({ resolutionId: z.uuid(), supersedesId: z.uuid().nullable() });

// features/members/schemas.ts
export const CreateInvite = z.object({
  buildingId: z.uuid(), unitId: z.uuid().optional(),
  role: z.enum(["board", "owner"]), expiresInDays: z.number().int().min(1).max(30), maxUses: z.number().int().min(1).max(5),
});
export const RedeemInvite = z.object({ code: z.string().regex(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$/) });
export const SetRole = z.object({ membershipId: z.uuid(), role: z.enum(["board", "owner"]) });

// features/deadlines, inbox, connections
export const SetObligationStatus = z.object({ obligationId: z.uuid(), status: z.enum(["open", "done", "dismissed"]) });
export const CreateRequest = z.object({
  buildingId: z.uuid(), subject: z.string().min(3).max(140), body: z.string().min(1).max(4000),
  category: z.enum(["question", "repair", "complaint", "other"]), fromMessageId: z.uuid().optional(),
  idempotencyKey: z.uuid(),
});
export const Reply = z.object({ requestId: z.uuid(), body: z.string().min(1).max(4000), citations: z.array(CitationRef).max(20).optional() });
export const DraftReply = z.object({ requestId: z.uuid() });            // board only; returns a draft, never sends
export const PublishAnnouncement = z.object({ buildingId: z.uuid(), title: z.string().max(140), body: z.string().max(4000) });
export const RevokeConnection = z.object({ connectionId: z.uuid() });
```

### 9.2 Route handlers

| Method + path | Purpose | Auth | Contract (sketch) |
|---|---|---|---|
| `POST /api/chat` | streamed answer (SSE) | session | in: `{buildingId, conversationId?, text (1..2000), idempotencyKey}`; events: `meta{conversationId,messageId}`, `delta{text}`, `citation{index, chunkId, documentId, page, quote}`, `not_found`, `error{code}`, `done{usage}` |
| `GET /api/documents/:id/status` | ingestion progress | session | `{status, steps:[{step,status,error?}], updatedAt}`; `ETag` |
| `GET /api/documents/:id/file` | stream PDF (Range) | session, RLS row check | `application/pdf`, `Cache-Control: private, no-store` |
| `POST /api/demo/start` | create private demo copy | Turnstile + IP rate limit | in: `{turnstileToken, locale}`; out: redirect to persona picker |
| `GET /api/health` | liveness + DB ping | none | `{ok, db:"up", version}` (no secrets) |
| `/api/auth/*` | Better Auth: sessions, OAuth 2.1 (`/authorize`, `/token`, `/register` if DCR on, JWKS) | per endpoint | library-defined |
| `GET /.well-known/oauth-protected-resource/mcp` | RFC 9728 metadata | none | `{resource, authorization_servers:[issuer], scopes_supported, bearer_methods_supported:["header"]}` |
| `GET /.well-known/oauth-authorization-server` | RFC 8414 metadata | none | from Better Auth; includes `client_id_metadata_document_supported: true`, `code_challenge_methods_supported:["S256"]`, `token_endpoint_auth_methods_supported` incl. `"none"` |
| `POST /mcp` | MCP Streamable HTTP | Bearer JWT | JSON-RPC; `GET`/`DELETE` → 405 |

*As built (M2):* the document routes carry the building —
`GET /api/b/:building/documents/:id/{file,status}` and, local upload mode
only, `PUT …/upload` — so the membership guard needs no extra lookup;
status is board-only and answers `304` to a matching `If-None-Match`; the
file route serves one `Range`, `Content-Disposition: inline` (attachment
with `?download=1`) under a fixed file name. `POST /api/internal/{ingest,jobs}`
exist only for the Worker's own dispatch (404 from outside).

*As built (M5, unverified until M8):* the drafted reply is not a server
action but a stream — `POST /api/b/:building/requests/:id/draft` (board
only, same-origin JSON, body ≤ 1 KB `{idempotencyKey}`, `RL_CHAT` per
user), SSE events `meta{injectionSuspected}`, `sources{passages}`,
`delta{text}`, `citation{citation}`, `not_found`, `refused`,
`error{code, requestId?}`, `done`. The draft is never stored; the reply
server action takes the edited text with `[n]` tokens plus the claimed
citations and re-verifies each against chunks the board can see. Requests
from Ask carry `{subject, body, answerLink}` and the server reads the
question itself (`fromQuestion`), not a client-supplied message id.

*As built (M8 fix pass, product default):* a draft searches as the board
but only among documents its recipient may open — published, and visible
to all owners or to one of the recipient's units (a board member as
recipient sees everything). The board can opt in to sources the recipient
cannot see (`{includeHidden: true}`); each such source is marked
"{name} neuvidí" in the composer and the send step warns before it goes
out. A replayed `idempotencyKey` answers `conflict` and never buys a
second model call (reservation keys are `draft:<user>:<key>`).

### 9.3 Internal contracts (queue, cron)

```ts
export const IngestMessage = z.object({
  v: z.literal(1),
  documentId: z.uuid(),
  buildingId: z.uuid(),
  actorUserId: z.uuid(),              // the uploader; the step runs as this user under RLS
  contentVersion: z.number().int().min(1),
  step: z.enum(["text", "classify", "chunk_embed", "extract", "verify", "recheck", "derive"]),
  runId: z.uuid(),
});
// scheduled(): one Cron Trigger "*/10 * * * *" in production; dispatch by minute:
//  every run      → poll Message Batches, release stale budget reservations
//  minute 0       → purge expired demo copies (24 h), reclaim stuck ingest steps
//  03:00 UTC      → retention purge (ai_calls payload-free rows > 180 d), usage rollup
```

### 9.4 MCP tools

Same tool list for every member; board-only behaviour is enforced at call
time by RLS, and board-only tools are hidden for owner tokens (the 2026-07-28
spec allows tools to vary by authorization, not by connection).

| Tool | Scope | Hints | Input → output |
|---|---|---|---|
| `search` | `documents:read` | readOnly | `{query: string ≤ 500}` → `{results:[{id, title, url, snippet, page, visibility}]}` (ChatGPT search shape) |
| `fetch` | `documents:read` | readOnly | `{id}` → `{id, title, text (≤ 20 K chars), url, metadata:{documentType, date, page, verification}}` |
| `list_documents` | `documents:read` | readOnly | `{type?, year?, cursor?}` → `{items, nextCursor}` |
| `list_resolutions` | `documents:read` | readOnly | `{topic?, since?, includeSuperseded?}` → rows with source links |
| `get_resolution` | `documents:read` | readOnly | `{id}` → resolution, votes, supersession chain, quote |
| `list_deadlines` | `documents:read` | readOnly | `{withinDays: 1..365}` → obligations with sources |
| `create_request` | `requests:write` | not readOnly, not destructive, idempotent | `{subject, body, idempotencyKey}` → `{requestId, url}` |
| `draft_announcement` (board) | `requests:write` | not readOnly, not destructive | `{title, body}` → draft only; publishing stays in the UI |

MCP calls never spend the building's Claude budget: tools return data; the
user's own assistant does the reasoning. The only AI cost is the query
embedding (Workers AI free allocation).

*As built (M6):* the tools follow this table (`src/server/mcp/tools.ts`);
`create_request` also takes an optional `category` (default `question`),
`draft_announcement` returns `{draftId, status: "draft", url}`, and list results carry
`truncated` when the 20 K cap cut them. Scopes, live grant checks, CIMD,
the DCR cap and revocation are in [ADR 0010](adr/0010-mcp-server-and-oauth.md)
("As built"); the connector runbook is [`mcp-connectors.md`](mcp-connectors.md).

## 10. Retrieval (summary — [ADR 0009](adr/0009-retrieval-and-embeddings.md))

- **Hybrid**: Postgres full-text search with a `cs_simple` configuration
  (`simple` + `unaccent`; Postgres has no Czech stemmer) and pgvector cosine
  distance over `halfvec(1024)` embeddings from `bge-m3`, fused with reciprocal
  rank fusion (k = 60) in one SQL statement; top 40 from each, top 8 returned.
- **Exact search, no HNSW in the MVP.** One building has hundreds to a few
  thousand chunks; an exact scan filtered by `building_id` is fast (< 20 ms
  expected at 5 K chunks — measured in M3) and never loses results to RLS
  post-filtering, which approximate indexes can do. Above ~50 K chunks per
  building, add HNSW with pgvector 0.8 iterative scans.
- **Time awareness**: chunks of superseded resolutions or replaced bylaws are
  down-weighted (× 0.5) and labelled `superseded` in the prompt, so answers
  state the rule that applies today and mention history.
- **Relevance floor**: if the best fused score is below a calibrated threshold,
  the answer is "not found" without a model call.

## 11. Caching, background work, realtime, idempotency

| Concern | Decision |
|---|---|
| Hyperdrive query cache | **disabled** on both configs: its cache key does not include `app.ctx`, so a cached result could cross users |
| HTTP caching | static assets immutable; app pages and APIs `private, no-store`; PDF stream `private, no-store` with `ETag` |
| Next.js | no ISR in the MVP (everything personalised); landing page static at build; `images.unoptimized = true` (no Cloudflare Images cost) |
| AI Gateway cache | off (answers are per user) |
| Prompt caching | system prompt + tool-free prefix cached; conversation history cached turn to turn; extraction re-check reuses a cached document prefix; measured via `cache_read_input_tokens` |
| Background work | Queue `ingest` with DLQ; Message Batches for bulk import (polled by cron); one production Cron Trigger (account-wide Free cap is 5) |
| Realtime | none in the MVP: ingestion progress and inbox unread counts are polled (2 s while processing; on focus otherwise). Durable Objects fan-out is a later option (ADR 0011) |
| Demo copies (M8 final fix pass, replaces the fix pass's date shift) | **a date shown next to a citation equals the date on the cited page**: the clone moves no document-derived date (deadlines, next inspections, notice dates, review fields) and no announcement's "valid until"; to keep the story calm, confirmed document deadlines already past on the clone day are copied as done on their due day, except a "next inspection" that a report waiting in review settles (the template keeps the November 2026 gas report there, so the visitor's confirm closes "Příští revize: Plyn" and creates the 31 Jan 2027 defect deadlines); activity timestamps (requests, messages, announcements), which quote nothing, move by the time since the template's latest activity; the story ages with the calendar, so the operator rebuilds the template from a re-dated corpus when its next upcoming deadline is < 14 days away — manual today, because the corpus HTML, `labels.json` and the eval expectations carry absolute dates (migration `20261217300200`, design re-check N-1); copies spend from their own `demo_month` AI pool (¼ of the global month, a copy at most 1/10 of a building's month); a start never recycles a copy younger than 30 minutes and answers `demo_full` instead; a user creates at most five buildings a day |
| Idempotency | chat `(conversation_id, idempotency_key)` unique; uploads `(building_id, file_sha256)` unique; queue steps `(document_id, content_version, step)` unique; `ai_calls.idempotency_key` unique and used as the batch `custom_id`; `create_request` keyed by `idempotencyKey`; budget settle is a single state transition `reserved → settled` |

## 12. Non-functional requirements

| Area | Target | How it is checked |
|---|---|---|
| LCP | ≤ 2.5 s p75, mobile, 4G throttled, on `/b/:id`, `/ask`, `/inbox` | Lighthouse CI on preview; web-vitals beacon to logs |
| INP | ≤ 200 ms p75 | web-vitals beacon |
| CLS | ≤ 0.1 | Lighthouse CI |
| JS budget (gzip, initial first-party route JS) | **framework floor + feature JS** (amended in M1): floor 140 KB (Next.js 16.5 + React 19.3, measured); feature JS ≤ 10 KB `/b/:id`, ≤ 40 KB `/ask`, ≤ 30 KB `/documents`, ≤ 20 KB sign-in/up, ≤ 60 KB members and ≤ 40 KB invites (Base UI overlays, board only); pdf.js (~400 KB) only on the viewer, lazy; third-party Turnstile not counted | per route in `tests/e2e/budgets.spec.ts` (CI e2e); all client chunks ≤ 280 KB by size-limit. *As built (M8): Base UI overlays load on first use, so members, invites and every M2–M7 page fit floor + ≤ 25 KB (Ask) and the landing floor + 8 KB; size-limit guards the floor (≤ 137 kB) and all chunks without polyfills (≤ 430 kB), `docs/perf.md` § M8* |
| Chat first token | p95 ≤ 3.5 s (retrieval ≤ 300 ms of it) | server timing logs; k6 with stubbed model |
| Retrieval SQL | p95 ≤ 150 ms at 5 K chunks per building | `tests/load/retrieval` + `EXPLAIN ANALYZE` snapshot |
| Non-AI API / server actions | p95 ≤ 300 ms at the edge (Hyperdrive, Frankfurt placement) | k6 |
| Load target | **50 RPS** mixed reads (home, drive, registers, search without LLM) for 5 min with **200 concurrent virtual users**, p95 < 400 ms, errors < 0.5 %; **10 RPS** chat with a stubbed model, first byte p95 < 800 ms | `tests/load/*.js` (k6) against preview; Neon autoscaling capped at 1 CU during the run |
| Ingestion | 10-page text PDF ready for review p95 ≤ 90 s; scanned ≤ 3 min | ingest_steps timestamps |
| Extraction quality | ≥ 90 % verified fields; ≥ 95 % value accuracy | `tests/evals/extraction` |
| Security | 0 canary leaks; policy matrix 100 % covered | `tests/security`, `tests/db` |
| Cost at the free tier | Workers Free *or* Paid $5/month (ADR 0002), Neon Free, R2 Free, Workers AI free allocation, AI Gateway free; **Claude only**: ≤ $5 seed ingest once, ≤ $20/month hard cap | `ai_calls` ledger, Console spend limit |
| Accessibility | WCAG 2.2 AA; keyboard-complete; screen-reader-announced streaming | axe in Playwright + manual pass |

*As built (M0, 2026-12-08):* Next.js 16.5 + React 19.3 alone load **139 KB
gzip** on a page without interactive components, so the original `/ask`
budget of 130 KB was below the framework floor. Lighthouse mobile on `/cs`:
LCP 0.92–0.95 s, CLS 0.

*Amended in M1 (2026-12-08, accepted by the orchestrator):* JS budgets are
the framework floor plus the route's own feature JS; numbers per route in
[`perf.md`](perf.md).

Free-tier arithmetic for the demo: 100 K requests/day Workers Free, 100 K
queries/day Hyperdrive Free, 10 K queue operations/day (~550 documents/day at
6 messages per document), 100 CU-hours/month Neon (400 h at 0.25 CU) — all
comfortably above demo traffic; the load test is the only thing that comes
close and runs on preview for 5 minutes.

## 13. Observability

- **Logs**: Workers Logs, structured JSON per request: `requestId`, route,
  `userHash` (HMAC of user id), `buildingId`, status, `durationMs`, `dbMs`,
  `aiMs`, `cpuMs` (from `observability`), error code. **Never** document text,
  questions or answers. Sampling 100 % on preview, 20 % on production (errors
  always).
- **Errors**: unhandled errors logged with stack and `requestId`; the UI shows
  the `requestId` for support. (Sentry is optional later — another account.)
- **AI usage and cost**: the `ai_calls` ledger is the source of truth: purpose,
  model, prompt version, input / output / cache-read / cache-write tokens,
  cost in micro-USD, latency, stop reason, refusal category. AI Gateway logs
  with `cf-aig-collect-log-payload: false` give a second, payload-free view.
- **Quality metrics** (ops page for the author, board usage page per building):
  cost per answer, cache hit ratio, not-found rate, citations per answer,
  verified-field share, review edits per document, DLQ depth.
- **Tracing**: `requestId` flows from the request to queue messages and to
  `ai_calls`; AI Gateway gets it as request metadata (no PII).

## 14. Environments and configuration

| Environment | App | Database | Files | Notes |
|---|---|---|---|---|
| local | `next dev` with `initOpenNextCloudflareForDev()`; `wrangler dev` for queue/cron | Docker `pgvector/pgvector:pg17` | Miniflare R2 | Workers AI via remote binding or a deterministic fake embedder (tests); Claude mocked in tests |
| preview | Worker `pamet-domu-preview` (`env.preview`), deployed on push to `main`; PR builds as preview URLs | Neon branch `preview`, **pooled** URL as secrets (no Hyperdrive) | bucket `pamet-domu-docs-preview` | no Cron Trigger (account cap); jobs run via a protected `wrangler` command |
| production | Worker `pamet-domu` (`env.production`), deployed manually from a tag | Neon branch `production` (Neon's default branch) via Hyperdrive | bucket `pamet-domu-docs` | the one Cron Trigger lives here |

### Environment variables and bindings

| Name | Kind | Where it lives | Secret |
|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | var | wrangler `vars`, `.env` | no |
| `BETTER_AUTH_URL` | var | wrangler `vars` | no |
| `BETTER_AUTH_SECRET` | secret | `wrangler secret put`, `.dev.vars` | **yes** |
| `MCP_RESOURCE_URL` | var | wrangler `vars` (`https://<host>/mcp`) | no |
| `MCP_OAUTH` | var | wrangler `vars`; `on` only where the OAuth and M6 tables exist (as built in M6: still `off` everywhere until the migrations are on Neon) | no |
| `DB_CONTEXT_HMAC_KEY` | secret | `wrangler secret put`, `.dev.vars`; also stored in `app_private.settings` by `pnpm db:set-context-key` | **yes** |
| `HYPERDRIVE_APP`, `HYPERDRIVE_AUTH` | binding | wrangler `hyperdrive` (production) | id not secret; credentials inside Hyperdrive |
| `DATABASE_URL_APP`, `DATABASE_URL_AUTH` | secret | preview only (`wrangler secret put --env preview`), `.dev.vars` locally | **yes** |
| `DATABASE_URL_OWNER` | secret | **never in the Worker**; `.env.owner` locally (not `.env`: OpenNext embeds `.env` values in the Worker bundle — M0 finding) and the Neon CLI for out-of-band `prisma migrate deploy` (ADR 0005); never in GitHub | **yes** |
| `DOCS_BUCKET` | binding | wrangler `r2_buckets` | no |
| `R2_ACCOUNT_ID`, `R2_BUCKET` | var | wrangler `vars` | no |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | secret | `wrangler secret put` (bucket-scoped R2 API token, used only to presign) | **yes** |
| `INGEST_QUEUE` | binding | wrangler `queues.producers` | no |
| `AI` | binding | wrangler `ai` (Workers AI) | no |
| `ANTHROPIC_API_KEY` | secret | `wrangler secret put`, `.dev.vars` | **yes** |
| `AI_GATEWAY_URL` | var | wrangler `vars` | no |
| `AI_GATEWAY_TOKEN` | secret | `wrangler secret put` (`cf-aig-authorization`) | **yes** |
| `AI_MODEL_CHAT`, `AI_MODEL_DRAFT`, `AI_MODEL_EXTRACT`, `AI_MODEL_RECHECK`, `AI_MODEL_CLASSIFY`, `AI_MODEL_TRANSCRIBE` | var | wrangler `vars` | no |
| `AI_EXTRACT_BATCH` | var | wrangler `vars`; `on` sends pass 1 through Message Batches when ≥ 5 documents are extracting (as built in M4: `off` everywhere until M8) | no |
| `AI_GLOBAL_MONTHLY_LIMIT_USD`, `AI_BUILDING_MONTHLY_LIMIT_USD`, `AI_OWNER_DAILY_LIMIT_USD`, `AI_BOARD_DAILY_LIMIT_USD` | var | wrangler `vars` | no |
| `RL_CHAT`, `RL_MCP`, `RL_AUTH`, `RL_UPLOAD`, `RL_DEMO`, `RL_ADMIN` (M7: admin routes) | binding | wrangler `ratelimits` | no |
| `TURNSTILE_SITE_KEY` | var (public) | wrangler `vars`, `NEXT_PUBLIC_` copy | no |
| `TURNSTILE_SECRET_KEY` | secret | `wrangler secret put` | **yes** |
| `DEMO_ENABLED`, `DEMO_MAX_ACTIVE_COPIES` | var | wrangler `vars` | no |
| `OPS_ADMIN_USER_IDS` | var | wrangler `vars` | no |
| `ADMIN_JOBS_TOKEN` | secret | preview only (protected route that runs cron jobs from CI), `.dev.vars` | **yes** |
| `NEXTJS_ENV` | var | `.dev.vars` (local only) | no |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secret | GitHub Actions secrets (deploy job) | **yes** |
| `NEON_API_KEY` | secret | GitHub Actions (only if PR branches are automated later) | **yes** |

`src/server/platform/env.ts` validates all of these with zod at startup of a
request and fails closed with a generic 500 if anything is missing.

## 15. How this maps to AWS

The domain code talks to Postgres, an S3-compatible store, a queue, an
embedding function and the Anthropic SDK through `src/server/platform`
adapters, so moving to AWS is a deployment change: the Next.js app runs on
Lambda behind CloudFront (OpenNext for AWS) or on ECS Fargate; Queues become
SQS with a DLQ and the consumer a Lambda; the Cron Trigger becomes an
EventBridge Scheduler rule; R2 becomes S3 with the same presigned-URL code
(SigV4 is the same protocol); Hyperdrive becomes RDS Proxy in front of Aurora
PostgreSQL or RDS with pgvector, and every migration, policy and the
signed-context function run unchanged; Workers AI `bge-m3` becomes a Bedrock
embedding model (re-embed once); Rate Limiting becomes WAF rate-based rules or
DynamoDB counters; Turnstile becomes AWS WAF CAPTCHA; Workers Logs become
CloudWatch Logs; AI Gateway is dropped (direct Anthropic API or Claude on
Bedrock, cost tracked by the same ledger). Better Auth stays as is.

## 16. Open risks and spikes

| Risk | Spike / fallback | Milestone |
|---|---|---|
| Prisma interactive transactions through Hyperdrive + `adapter-pg` (not documented) | **resolved in M0**: 200 parallel requests for two users through the Neon pooler and Hyperdrive, 0 context mismatches (ADR 0003) | M0 |
| `queue()` export next to OpenNext `fetch` | **resolved in M0**: produced and consumed in one Worker, DLQ verified (ADR 0001) | M0 |
| CPU per invocation (SSR, password hashing, PDF parsing) | **measured in M0** on Workers Paid: SSR ≈ 25 ms, cold ≤ 0.6 s, 20-page PDF ≈ 0.1 s; `limits.cpu_ms` 5000 (ADR 0002, `perf.md`); password hashing measured in M1 | M0 |
| Claude.ai connector on 2025 auth specs vs a 2026-07-28 server | Better Auth MCP metadata + MCP Inspector + real connector test; fallback: Cloudflare `agents` `createMcpHandler` with `legacy: "stateless"` | M1 spike, M6 |
| Text-layer quality of Czech PDFs (ligatures, hyphenation) | verifier normalisation tests on seed PDFs; AI transcription fallback | M2 |
| `bge-m3` quality on Czech legal text | retrieval eval (recall@8 on 60 questions) vs FTS-only baseline | M3 |

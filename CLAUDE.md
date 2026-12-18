# Paměť domu — project memory

The shared memory of a Czech apartment building (SVJ). The board uploads
bylaws, minutes, contracts and inspection reports; Claude extracts decisions,
obligations and deadlines with **verified citations**; owners ask in Czech or
English and get answers cited **only from documents they may see** — in the
app or from their own Claude / ChatGPT through our MCP server.

Portfolio project, slot 2 (AI-native). Status: architecture and design approved 2026-12-08; M0 (walking skeleton, spikes) and M1 (identity, buildings, members, invites, RLS policy matrix, the M1 design-review fixes) deployed to preview; M2 (document drive and ingestion), M3 (permission-aware retrieval, streaming chat with verified citations, "Ask the board", eval harness) and M4 (two-pass verified extraction, review queue, registers, deadlines, supersession, extraction eval) and M5 (inbox: requests with unread state, AI-drafted cited replies the board edits and confirms, escalation from Ask, announcements, the building home, the deadline row menu) and M6 (MCP server and OAuth for Claude and ChatGPT: CIMD + capped DCR, consent with chosen permissions, eight tools with live grant checks, Settings → Connected assistants) and M7 (demo template, private demo copies with personas, 24 h TTL and recycling, the scheduled-job dispatcher, the full landing) written on `feat/build` in build mode and verified locally in M8 step 1 (2026-12-17: unit, DB + integration + canaries, drift, free evals, Playwright desktop + phone on the real Worker, size budgets; Worker budget now 7 MiB gzip); then the fix pass for the M8 security, design and QA reviews (2026-12-17: `docs/security/review-m8.md`, `docs/design/reviews/M8.md`, `docs/qa/crud-and-filters.md`, each with a "Fix pass" table) and the final fix pass for their re-checks (2026-12-17: demo dates as cited, AI pools and charged aborts, draft privacy, QA-10…16, the design majors; "Final fix pass" sections); MCP stays off on preview (`MCP_OAUTH`) until its migrations are on Neon; next: the rest of M8 (Neon migrations, preview deploy, load, Lighthouse, README).

**Build mode (user decision 2026-12-09): M2–M7 are written back to back on `feat/build`; per milestone only typecheck + lint; tests are written with the code but run, together with one design review, the security pass, CI and Neon migrations, in M8 (verification).**

## Stack

- Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, next-intl (`/cs`, `/en`)
- Cloudflare Workers via `@opennextjs/cloudflare` — one Worker: `fetch` + `queue` + `scheduled` (`worker.ts`)
- Neon Postgres 17 (Frankfurt) via Hyperdrive; **Prisma 7 pinned** (`@prisma/adapter-pg`); pgvector `halfvec(1024)`
- R2 (private) for PDFs; Queues for ingestion; Workers AI `bge-m3` embeddings; AI Gateway → Claude API
- Better Auth (self-hosted) for sessions and the OAuth 2.1 server for MCP
- MCP: Streamable HTTP, stateless, `@modelcontextprotocol/server` v2 at `/mcp`
- Tests: Vitest, Playwright, k6; CI: GitHub Actions

## Commands

pnpm 12 through corepack (`corepack enable pnpm`); Node ≥ 24.11; Docker for Postgres.

```bash
pnpm install                 # also runs prisma generate, copies pdf.js to public/pdfjs and installs the git hook
pnpm db:setup:local          # Docker Postgres :55432, migrate, role passwords, context key from .dev.vars
pnpm dev                     # next dev on :3002 with local Cloudflare bindings (no CSP: that lives in worker.ts)
pnpm build:worker            # OpenNext build + check that no .env value is embedded
pnpm preview                 # build:worker + wrangler dev on :8792 (inspector :9232) — the real Worker
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test                    # unit (Vitest)
pnpm test:db                 # DB + integration + security canaries against Docker (pamet_domu_test, migrated by the suite)
pnpm eval:retrieval | eval:qa | eval:injection | eval:extraction   # evals on the seed corpus; free by default (stub model,
                             # fake embeddings); EVAL_MODEL=live is PAID and needs the user's OK (docs/evals.md)
pnpm test:e2e                # build:worker + Playwright (desktop + phone, one worker) on :8792; needs pnpm seed:demo once
pnpm size && pnpm check:worker-size   # framework floor + all-chunks guard; Worker upload ≤ 7 MiB gzip
                             # (JS per route: tests/e2e/budgets.spec.ts; Base UI overlays load on demand)
pnpm db:migrate              # prisma migrate deploy; DATABASE_URL_OWNER or local Docker
pnpm db:drift                # migrated database vs schema.prisma must be empty (CI)
# Neon migrations: only from main after green CI, by a separate step (not from feature work)
pnpm db:owner preview pnpm db:migrate # run as the Neon owner of a branch (.env.owner); production needs approval
pnpm measure:with-user 200   # read-only cost of the signed-context transaction (local; preview: node --env-file=.dev.vars.preview scripts/measure-with-user.ts)
pnpm deploy:preview          # build + wrangler deploy --env preview
# MCP OAuth smoke (local; needs the OAuth and M6 migrations; runbook: docs/mcp-connectors.md):
pnpm build:worker && pnpm exec wrangler dev --port 8792 --var MCP_OAUTH:on \
  --var BETTER_AUTH_URL:http://localhost:8792 --var MCP_RESOURCE_URL:http://localhost:8792/mcp
node scripts/spike-mcp-oauth.ts            # discovery → DCR → PKCE → consent → token → both eras, tools, step-up, refresh
pnpm check:context-isolation | check:queue | check:hyperdrive   # operator checks (docs/infra/cloudflare.md § 8)
pnpm seed:render             # seed-corpus/source/*.html → pdf/*.pdf with the watermark (headless Chrome)
pnpm db:seed <buildingId> <board-email>   # LOCAL: files seed-corpus into a building, runs ingestion on `pnpm dev`
pnpm seed:demo              # LOCAL: the demo template (M7.1) through `pnpm dev` (SEED_APP_URL if not :3002), Claude off, free
# remote template (operator step, PAID: real embeddings + Claude, needs the user's OK):
#   BASE_URL=<worker url> ADMIN_JOBS_TOKEN=… pnpm db:owner preview pnpm seed:demo --remote preview
# scheduled jobs on demand (preview has no cron): POST /api/admin/jobs  {"jobs":[…]} with Bearer ADMIN_JOBS_TOKEN
# AI pools: buildings not vouched for share open_month (¼ of the global month); owner SQL
#   `update buildings set ai_trusted = true where id = …` for real buildings (docs/infra/cloudflare.md § 13)
```

Documents (M2): locally R2 is Miniflare (`R2_UPLOAD_MODE=worker`: the
browser PUTs to `/api/b/:building/documents/:id/upload`), embeddings are the
deterministic fake and `CLAUDE_MODE=off` (classification by rules, no
transcription). Queue and cron work runs as internal POSTs to
`/api/internal/{ingest,jobs}` (token header, 404 from outside). Preview and
production use presigned PUTs to the EU bucket and Workers AI `bge-m3`.

Inbox (M5): with `CLAUDE_MODE=off` "Navrhnout odpověď s AI" streams a
deterministic template letter citing the board's top passages (no cost);
live drafts use `AI_MODEL_DRAFT` and the board member's daily budget.

Extraction (M4): with `CLAUDE_MODE=off` the gold labels in
`seed-corpus/labels.json` stand in for pass 1 on the exact seed PDFs (by
SHA-256); any other upload reaches review with no fields. Upload
`seed-corpus/pdf/2026-revize-plynu.pdf` by hand to see review → deadline.
`AI_EXTRACT_BATCH` (wrangler var, `off` everywhere) sends pass 1 through
Message Batches when ≥ 5 documents are extracting; the cron polls them.

Demo (M7): the landing's "Vyzkoušet demo" clones the template
(`buildings.is_demo_template`) for three persona users and signs the
visitor in as Jana; copies live 24 h (`DEMO_MAX_ACTIVE_COPIES`; the oldest
copy older than 30 min is recycled, otherwise the start answers "demo is
full"), the hourly cron purges them with their users and their own R2
prefix. A copy keeps every date as its cited page states it (no shifting);
confirmed document deadlines already past on the clone day are copied as
done on their day, except "Příští revize: Plyn", which the November 2026
gas report waiting in review settles (the demo script's review step). The
story therefore ages: rebuild the template from a re-dated corpus when its
next upcoming deadline is under 14 days away (manual today: the corpus,
`labels.json` and the evals carry absolute dates);
copies spend from their own AI pool and process uploads offline. Locally `pnpm seed:demo` must have run once; the e2e demo spec
needs it too.

`MCP_OAUTH` (wrangler var, `off` everywhere for now) switches on Better
Auth's OAuth server (with CIMD), `/.well-known/oauth-*`, the allowlisted
`/api/auth/*` OAuth routes, the consent screen and `/mcp`; off, all of them
answer 404 and Better Auth runs without the plugins (ADR 0010). Settings →
Connected assistants then says connecting is not available. Turning it on
in preview, the CI contract job and the claude.ai / ChatGPT connector steps:
`docs/mcp-connectors.md`.

Local files (git-ignored): `.dev.vars` (local Worker secrets, from
`.dev.vars.example`: both database URLs, the context key, `BETTER_AUTH_SECRET`,
Cloudflare's Turnstile *test* secret; deployed only: the R2 signing pair,
`ANTHROPIC_API_KEY`, `AI_GATEWAY_TOKEN`), `.dev.vars.preview` (preview Worker
secrets), `.env.owner` (Neon owner URLs). **Never put secrets in `.env`**:
OpenNext copies `.env` values into the Worker bundle.

## Docs map

| File | What |
|---|---|
| `docs/01-brief.md` | problem, personas, user stories (US-xx), MVP, non-goals, seed corpus, demo script |
| `docs/02-architecture.md` | containers, flows, API contracts, NFRs, env vars, AWS mapping |
| `docs/perf.md` | measured CPU, Lighthouse, JS per route, spike latencies |
| `docs/evals.md` | retrieval, QA and injection evals: modes, budgets, results |
| `docs/mcp-connectors.md` | MCP on preview, the CI contract job, connecting Claude / ChatGPT (M6.8) |
| `docs/security/checklist.md` | OWASP ASVS 5.0 L2 → code and tests |
| `docs/adr/*.md` | decisions 0001–0012 (hosting, plan, data, **RLS**, migrations, auth, storage, AI, retrieval, MCP, jobs, UI primitives) |
| `docs/security/threat-model.md` | STRIDE, abuse cases, OWASP LLM Top 10 → roadmap tasks |
| `docs/03-roadmap.md` | milestones M0–M8 with task ids (`M3.2`) |
| `docs/infra/cloudflare.md` | resources, limits, secrets, deploy flow |
| `prisma/schema.prisma`, `prisma/migrations/` | live schema and migrations (M0 foundation; M1 identity, buildings, members, invites, audit; M1.7 OAuth server tables; M2 documents and ingestion; M3 ask; M4 extraction and registers; M5 inbox, announcements, deadline assignees; M6 MCP connections, announcement drafts) |
| `db/schema.draft.prisma`, `db/rls.sql` | reviewed drafts of the full model and RLS; M1 took the identity/building part, later milestones take the rest |
| `tests/db/policy-matrix.ts` | the declarative policy matrix (T1): every table × operation → allowed actors |
| `docs/design/**` | design system and screens (design-director) |

## Ownership

- **design-director** owns `docs/design/**` and `src/styles/tokens.css`.
- **engineer** owns all code, migrations, tests, CI and infra config.
- **idea-architect** owns `docs/01–03`, `docs/adr/**`, `docs/security/**`;
  the engineer may append "as built" notes and must update ADRs when reality differs.

## Non-negotiable rules

1. **Two layers of authorization.** App guards (`src/server/auth/guards.ts`:
   `requireUser` / `requireMember` / `requireBoard`, membership loaded live)
   *and* RLS. Every DAL function runs inside `withUser(viewer)` or
   `withJob(name)`, which sets the HMAC-signed `app.ctx`. No query outside a
   context; ESLint lets only `src/server/db` and the auth modules open a client.
2. **New table ⇒** `building_id`, RLS enabled **and forced**, policies in the
   same migration, an entry in the policy matrix (`tests/db`). CI fails otherwise.
3. The Worker never connects as the Neon owner. `app_user` for domain data,
   `auth_svc` for Better Auth only. Hyperdrive caching stays **disabled**.
4. Prisma only in `src/server/dal`. Raw SQL only as tagged `$queryRaw`;
   `$queryRawUnsafe` is banned by lint.
5. The chat model gets **no tools**; it sees only passages retrieved under RLS
   as `search_result` blocks. No passages above the floor ⇒ no model call.
6. Model output is untrusted: zod-validate structured outputs, check
   `stop_reason`, render Markdown without HTML, images or foreign links.
7. Every Claude call goes through `server/ai` (AI Gateway, budget reservation,
   `ai_calls` ledger). Model ids come from env vars; default `claude-opus-5-5`.
   Read the `claude-api` skill before writing Claude API code.
8. Citations and `output_config.format` never in the same request (API 400).
9. No transaction stays open across a model call.
10. Never log document text, questions, answers, e-mails or tokens.
11. Secrets only in `.dev.vars` / `wrangler secret put` / GitHub secrets.
12. MCP tools: `title`, `readOnlyHint`, `destructiveHint`, `outputSchema`;
    role loaded live per call; token `aud` = `MCP_RESOURCE_URL`.

## Conventions

- Repo language English; UI strings in `src/i18n/messages/{cs,en}.json`.
- Feature folders in `src/features/*` (components, `actions.ts`, `schemas.ts`);
  server-only code in `src/server/*` with the `server-only` import; pure
  helpers shared with the client in `src/lib` (typeset, format, invite codes).
- Server actions: zod → rate limit / Turnstile where public → guard → DAL;
  they return `FormState` with a server-localised message and keep typed
  values (never passwords). Rendered copy goes through `typeset(locale, …)`.
- Invite codes never appear in a path or query string (QR link uses the
  URL fragment, then an HttpOnly cookie).
- zod at every boundary; one error shape `{ ok:false, code, message }`;
  forbidden ⇒ `not_found`.
- DB: snake_case via `@map`, UUID ids, `timestamptz`, money in minor units,
  enums for closed sets, keyset pagination `(created_at, id)`.
- Prompts are versioned files in `src/server/ai/prompts/*.vN.ts`; the version
  is stored on every `ai_calls` row.
- Tests next to the level they prove: `tests/unit`, `tests/db`,
  `tests/integration`, `tests/security` (canaries), `tests/e2e`,
  `tests/evals`, `tests/load`.
- Commits: small, conventional (`feat:`, `fix:`, `test:`, `docs:`), real dates.

## Definition of done

- CI green: typecheck, lint, unit, DB, e2e; no skipped tests.
- Policy matrix and canary suite pass; no new table without forced RLS.
- Czech + English strings; keyboard-complete; empty / loading / error states.
- Performance checks of the milestone met (see roadmap and architecture § 12).
- Docs and this file updated if commands, structure or decisions changed.
- No secrets or personal data in code, logs, fixtures or screenshots.

## Decisions confirmed at the architecture gate (2026-12-08)

All recommendations accepted. D1: Workers Paid for the account. D2: R2
buckets in the EU jurisdiction. Still open: D3 extraction on Sonnet only if
the M4 eval holds; D4 e-mail provider — later.

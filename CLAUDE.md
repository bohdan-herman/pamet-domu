# Paměť domu — project memory

The shared memory of a Czech apartment building (SVJ). The board uploads
bylaws, minutes, contracts and inspection reports; Claude extracts decisions,
obligations and deadlines with **verified citations**; owners ask in Czech or
English and get answers cited **only from documents they may see** — in the
app or from their own Claude / ChatGPT through our MCP server.

Portfolio project, slot 2 (AI-native). Status: architecture approved 2026-12-08; design next (no code yet).

## Stack

- Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, next-intl (`/cs`, `/en`)
- Cloudflare Workers via `@opennextjs/cloudflare` — one Worker: `fetch` + `queue` + `scheduled` (`worker.ts`)
- Neon Postgres 17 (Frankfurt) via Hyperdrive; **Prisma 7 pinned** (`@prisma/adapter-pg`); pgvector `halfvec(1024)`
- R2 (private) for PDFs; Queues for ingestion; Workers AI `bge-m3` embeddings; AI Gateway → Claude API
- Better Auth (self-hosted) for sessions and the OAuth 2.1 server for MCP
- MCP: Streamable HTTP, stateless, `@modelcontextprotocol/server` v2 at `/mcp`
- Tests: Vitest, Playwright, k6; CI: GitHub Actions

## Commands

Filled in by the engineer as they become real (M0).

```bash
pnpm dev               # TODO(M0) next dev with Cloudflare bindings
pnpm test              # TODO(M0) unit
pnpm test:db           # TODO(M1) policy matrix against Docker Postgres
pnpm test:e2e          # TODO(M0) Playwright
pnpm db:migrate        # TODO(M1) prisma migrate deploy (owner URL, never in the Worker)
pnpm db:seed           # TODO(M2) seed corpus into local/preview
pnpm build && pnpm preview   # TODO(M0) OpenNext build + wrangler dev
```

## Docs map

| File | What |
|---|---|
| `docs/01-brief.md` | problem, personas, user stories (US-xx), MVP, non-goals, seed corpus, demo script |
| `docs/02-architecture.md` | containers, flows, API contracts, NFRs, env vars, AWS mapping |
| `docs/adr/*.md` | decisions 0001–0011 (hosting, plan, data, **RLS**, migrations, auth, storage, AI, retrieval, MCP, jobs) |
| `docs/security/threat-model.md` | STRIDE, abuse cases, OWASP LLM Top 10 → roadmap tasks |
| `docs/03-roadmap.md` | milestones M0–M8 with task ids (`M3.2`) |
| `docs/infra/cloudflare.md` | resources, limits, secrets, deploy flow |
| `prisma/schema.prisma`, `db/rls.sql` | schema and the RLS draft (split into migrations in M1) |
| `docs/design/**` | design system and screens (design-director) |

## Ownership

- **design-director** owns `docs/design/**` and `src/styles/tokens.css`.
- **engineer** owns all code, migrations, tests, CI and infra config.
- **idea-architect** owns `docs/01–03`, `docs/adr/**`, `docs/security/**`;
  the engineer may append "as built" notes and must update ADRs when reality differs.

## Non-negotiable rules

1. **Two layers of authorization.** App guards in `src/server/dal` *and* RLS.
   Every DAL function runs inside `withUser(viewer)` or `withJob(name)`, which
   sets the HMAC-signed `app.ctx`. No query outside a context.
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
  server-only code in `src/server/*` with the `server-only` import.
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

All recommendations accepted. Still open: D1 Workers Paid — decide after the
M0 measurements (start on Free); D3 extraction on Sonnet only if the M4 eval
holds; D4 e-mail provider — later. R2 buckets use the EU jurisdiction (D2).

# Paměť domu — Cloudflare and Neon plan

> Stage: ARCHITECT · Date: 2026-12-08 · Config draft: [`/wrangler.jsonc`](../../wrangler.jsonc).
> Everything marked **TODO(user)** needs the user's account. Agents never
> create accounts, paid plans or cloud resources without the user's yes; the
> engineer runs the `wrangler` commands below only after the user approves
> them in chat.

## 1. Resources

| Resource | Name (preview / production) | Plan needed | Created by |
|---|---|---|---|
| Worker | `pamet-domu-preview` / `pamet-domu` | Workers Paid (D1, ADR 0002) | `wrangler deploy --env …` (engineer, after approval) |
| Neon project | `pamet-domu` in `aws-eu-central-1`, Postgres 17; branches `production` (Neon's default branch) and `preview` | Neon Free | **TODO(user)** in the Neon console |
| Hyperdrive | `pamet-domu-app`, `pamet-domu-auth` (production only, caching disabled) | Free | `wrangler hyperdrive create` (needs the Neon direct URLs) |
| R2 bucket | `pamet-domu-docs-preview` / `pamet-domu-docs` (private; optional EU jurisdiction — D2) | R2 enabled on the account | **TODO(user)** enable R2; then `wrangler r2 bucket create` |
| R2 API token | one per bucket, *Object Read & Write*, bucket-scoped | — | **TODO(user)** in the dashboard (R2 → Manage API tokens) |
| Queues | `pamet-domu-ingest[-preview]` + `-dlq` | Free | `wrangler queues create` |
| AI Gateway | `pamet-domu` (authenticated; payload logging off by header) | Free | **TODO(user)** in the dashboard (AI → AI Gateway), create a gateway token |
| Workers AI | binding `AI` | Free allocation | nothing to create |
| Rate Limiting | `RL_*` namespaces `2001–2006`, `2101–2106`, `2201–2206` (`RL_SIGNIN` = …6, M1) | verify on Free (not stated in docs); fallback: DB counters | config only |
| Turnstile | widget `pamet-domu` (managed) with hostnames `pamet-domu-preview.bohdan-herman.workers.dev` and `pamet-domu.bohdan-herman.workers.dev`; site key and secret go in as Worker **secrets** `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`; then `TURNSTILE_MODE: "enforce"` for preview in `wrangler.jsonc` | Free | **TODO(user)** in the dashboard; until then preview runs `TURNSTILE_MODE=off` (rate limits still apply) |
| Cron Trigger | `*/10 * * * *` on production only | 1 of the account's 5 (Free) | config only |
| Anthropic | workspace `pamet-domu` with a monthly spend limit, API key | prepaid credits | **TODO(user)** in the Anthropic Console |

## 2. Shared-account budget (three portfolio projects, one Cloudflare account)

| Account-wide limit (Free) | Total | Slot 2 uses | Source |
|---|---|---|---|
| Cron Triggers | 5 | **1** (production only) | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Hyperdrive configs | 10 | **2** (production; preview uses Neon pooled URLs) | [Hyperdrive limits](https://developers.cloudflare.com/hyperdrive/platform/limits/) |
| AI Gateways | 10 | **1** | [AI Gateway pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing/) |
| Workers requests/day | 100,000 | demo traffic ≪ 10,000; load test ~15,000 once | Workers limits |
| Workers AI neurons/day | 10,000 (≈ 9 M bge-m3 tokens) | seed ingest ≈ 0.4 M tokens once | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| Queue operations/day | 10,000 | ~6 messages × 3 ops per document | [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/) |
| Rate-limit namespace ids | unique per account | `2xxx` range reserved for slot 2 | [Rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) |

## 3. Free-tier limits relied on

| Service | Free limit (2026-12-08) | Link |
|---|---|---|
| Workers | 100 K requests/day; **10 ms CPU** per invocation; 50 subrequests; 128 MB memory; 64 MiB worker size | https://developers.cloudflare.com/workers/platform/limits/ |
| Workers Paid | $5/month min; 10 M requests + 30 M CPU-ms included; 30 s default CPU, up to 5 min | https://developers.cloudflare.com/workers/platform/pricing/ |
| Queues | 10 K operations/day; 128 KB message; 24 h retention; 15 min consumer wall time | https://developers.cloudflare.com/queues/platform/limits/ |
| Hyperdrive | 100 K queries/day; ~20 origin connections; 10 configs; 60 s max query | https://developers.cloudflare.com/hyperdrive/platform/pricing/ |
| R2 | 10 GB-month; 1 M class A; 10 M class B; free egress; presigned URLs ≤ 7 days | https://developers.cloudflare.com/r2/pricing/ |
| Workers AI | 10 K neurons/day; `bge-m3` ≈ 1,075 neurons per M tokens | https://developers.cloudflare.com/workers-ai/platform/pricing/ |
| AI Gateway | analytics, caching, rate limiting free; 10 gateways; logs per Workers Logs pricing for new gateways | https://developers.cloudflare.com/ai-gateway/reference/pricing/ |
| Workers Logs | 0.5 GB/day ingestion, 7-day retention (Free) | https://developers.cloudflare.com/observability/pricing/ |
| Turnstile | free, up to 20 widgets | https://developers.cloudflare.com/turnstile/plans/ |
| Neon | 1 GB/project; 100 CU-h/project/month; scale to zero after 5 min; **no pause for inactivity**; 10 branches; 6 h restore | https://neon.com/docs/introduction/plans |

No keep-alive cron is needed: Neon Free scales compute to zero but does not
pause or delete inactive projects (outside deprecated Azure regions).

## 4. Setup steps (engineer runs them after the user's approval; ids go into `wrangler.jsonc`)

```bash
# Neon (user creates project + branch "preview" in the console), then, as owner.
# Owner URLs live in .env.owner (never .env: OpenNext embeds .env values in the Worker).
pnpm db:owner preview pnpm db:migrate                                  # prisma migrate deploy (direct URL)
APP_USER_PASSWORD=… AUTH_SVC_PASSWORD=… pnpm db:owner preview pnpm db:bootstrap-roles
DB_CONTEXT_HMAC_KEY=… pnpm db:owner preview pnpm db:set-context-key    # same value as the Worker secret

# Hyperdrive (production; Neon DIRECT connection strings for each role)
npx wrangler hyperdrive create pamet-domu-app  --connection-string="postgres://app_user:…@<direct-host>/neondb?sslmode=require" --caching-disabled
npx wrangler hyperdrive create pamet-domu-auth --connection-string="postgres://auth_svc:…@<direct-host>/neondb?sslmode=require" --caching-disabled

# R2 (after the user enables R2)
npx wrangler r2 bucket create pamet-domu-docs-preview --jurisdiction eu   # D2
npx wrangler r2 bucket create pamet-domu-docs --jurisdiction eu
npx wrangler r2 bucket cors set pamet-domu-docs-preview --jurisdiction eu --file infra/r2-cors.preview.json
npx wrangler r2 bucket cors set pamet-domu-docs --jurisdiction eu --file infra/r2-cors.production.json

# Queues
npx wrangler queues create pamet-domu-ingest-preview
npx wrangler queues create pamet-domu-ingest-preview-dlq
npx wrangler queues create pamet-domu-ingest
npx wrangler queues create pamet-domu-ingest-dlq

# Secrets (values typed by the user into the prompt, never pasted into chat)
npx wrangler secret put BETTER_AUTH_SECRET --env preview      # … and every secret in § 5, per env
```

R2 CORS (`infra/r2-cors.preview.json`, `infra/r2-cors.production.json`,
written in M2; the CSP's `connect-src` allows exactly the bucket's S3
origin, `uploadOriginOf()`):

```json
{ "rules": [{ "allowed": { "origins": ["https://pamet-domu-preview.bohdan-herman.workers.dev"],
                           "methods": ["PUT"], "headers": ["Content-Type"] },
              "exposeHeaders": ["ETag"], "maxAgeSeconds": 600 }] }
```

(R2's own format, as `wrangler r2 bucket cors set` expects; it refuses the
S3-style `AllowedOrigins` keys.)

## 5. Secrets

| Secret | preview | production | Local (`.dev.vars`) |
|---|---|---|---|
| `BETTER_AUTH_SECRET` | ✓ | ✓ | ✓ (random) |
| `DB_CONTEXT_HMAC_KEY` | ✓ | ✓ | ✓ (random) — also written to the DB by `db:set-context-key` |
| `DATABASE_URL_APP`, `DATABASE_URL_AUTH` | ✓ (Neon pooled) | — (Hyperdrive) | ✓ (Docker) |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | ✓ | ✓ | optional (Miniflare) |
| `ANTHROPIC_API_KEY` | ✓ | ✓ | ✓ (or mocked) |
| `AI_GATEWAY_TOKEN` | ✓ | ✓ | ✓ |
| `TURNSTILE_SECRET_KEY` | ✓ | ✓ | test secret `1x0000000000000000000000000000000AA` |
| `ADMIN_JOBS_TOKEN` | ✓ | — | ✓ |

GitHub Actions secrets: `CLOUDFLARE_API_TOKEN` (scoped: Workers Scripts edit,
Workers R2 edit, Queues edit, Hyperdrive read, account-level for this account
only), `CLOUDFLARE_ACCOUNT_ID`, `ADMIN_JOBS_TOKEN`. No database owner URL is
stored in GitHub: CI never migrates Neon (ADR 0005).

## 6. Deploy flow

1. PR → CI (lint, typecheck, tests, build) → `wrangler versions upload --env
   preview` → preview URL comment.
2. Merge to `main` with green CI → migrations applied to the Neon `preview`
   branch out of band (ADR 0005) → `wrangler deploy --env preview` → smoke e2e
   + MCP Inspector against preview.
3. Author's yes → Neon backup branch → migrations applied to `production` out
   of band → manual approval (GitHub environment) → `wrangler deploy --env
   production`.

## 7. Infra decisions (confirmed 2026-12-08)

- **D1 — Workers Paid ($5/month for the whole account)**: approved; the Free
  path stays documented in ADR 0002.
- **D2 — R2 EU jurisdiction** for the document buckets: approved (data
  residency story; check the R2 pricing page for any difference when creating
  it). Must be chosen at bucket creation and cannot be changed later.
- **Custom domain**: optional; `workers.dev` is enough for the demo. With a
  custom domain the MCP URL becomes nicer for connectors.

## 8. As built — M0 (2026-12-08)

What exists on the account now (all preview-side; production untouched):

| Resource | State |
|---|---|
| Plan | **Workers Paid** active (subscriptions API, read-only); R2 enabled |
| Worker `pamet-domu-preview` | deployed from local `pnpm deploy:preview`; `limits.cpu_ms` 5000, placement `aws:eu-central-1`, observability on with query strings redacted; https://pamet-domu-preview.bohdan-herman.workers.dev |
| Queues | `pamet-domu-ingest-preview` (producer + consumer: the preview Worker), `pamet-domu-ingest-preview-dlq` (one diagnostic message from the DLQ check; expires with retention) |
| Preview secrets | `DB_CONTEXT_HMAC_KEY`, `DATABASE_URL_APP` (Neon **pooled**, `app_user`), `ADMIN_JOBS_TOKEN` — generated locally; the values are kept only in the git-ignored `.dev.vars.preview` |
| Neon branch `preview` | migrated (`20261208134701_platform_foundation`), `app_user` / `auth_svc` can log in with generated passwords, context key stored |
| Hyperdrive | `pamet-domu-spike` created for the M0.5 spike (caching disabled), **deleted** afterwards; no Hyperdrive config exists |
| Not created yet | production queues, R2 buckets (M2), Hyperdrive `pamet-domu-app` / `-auth` (before the first production deploy), AI Gateway, Turnstile widget |

Operator checks against preview (token from `.dev.vars.preview`):

```bash
export BASE_URL=https://pamet-domu-preview.bohdan-herman.workers.dev
node --env-file=.dev.vars.preview scripts/check-context-isolation.ts 200
node --env-file=.dev.vars.preview scripts/check-queue.ts pdf_text 20   # or: echo, fail (→ DLQ)
pnpm check:hyperdrive                                                  # caching disabled on every bound config
```

CI deploys preview on every push to `main` once the repository has the
secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; until then the job
skips with a notice. It does not migrate Neon (ADR 0005).

## 13. As built — M8 final fix pass (2026-12-17, nothing created)

- **AI pools (security re-check N2):** every building that is not a demo
  copy, the template or vouched for spends from a shared `open_month` pool
  (¼ of `AI_GLOBAL_MONTHLY_USD`). After the migrations are on a Neon
  branch, the operator vouches for each real building as the owner with
  one statement, `update buildings set ai_trusted = true where id =
  '<uuid>';` (Neon SQL editor or `psql "$DATABASE_URL_OWNER"`). `app_user`
  cannot change the column.
- **Demo template:** a copy no longer shifts its dates (design re-check
  N-1), so the template's story ages. Rebuild it from a re-dated corpus
  before its next cited deadline is under 14 days away (the defect
  deadlines of 31. 1. 2027 are the next). The remote seed needs commit
  `5d8f392` (N4) on the deployed Worker.
- **Turnstile on preview** closes re-check N5 (sign-in lockout without a
  challenge) and the scripted part of N6 (demo held full).

## 12. As built — M7 (written 2026-12-15, nothing created)

- New rate-limit binding `RL_ADMIN` (namespaces 2007 / 2107 / 2207,
  6 a minute) for the bearer-token admin routes; `RL_DEMO` stays 3 a minute
  per IP deployed (30 locally for parallel e2e browsers).
- **Demo template (operator step, needs the user's approval: it spends
  Workers AI and Claude tokens and writes to the preview branch and the EU
  bucket):** with the M7 migration on the branch and the Worker deployed,
  `BASE_URL=https://pamet-domu-preview.bohdan-herman.workers.dev
  ADMIN_JOBS_TOKEN=… pnpm db:owner preview pnpm seed:demo --remote preview`.
  It uploads the corpus with `wrangler r2 object put --remote --jurisdiction
  eu`, asks the Worker to queue the template's ingestion
  (`POST /api/admin/demo/template {"action":"ingest"}`), waits for the
  steps, applies the manifest's types, dates and publication, and confirms
  the verified fields (`{"action":"finalize"}`). Production needs
  `OWNER_PRODUCTION_APPROVED=yes` as for every owner run.
- Preview has no Cron Trigger: CI or the operator runs
  `POST /api/admin/jobs` (all jobs, or `{"jobs":["purge_demo"]}`).
- The Turnstile site key of production is a secret (`wrangler secret put
  TURNSTILE_SITE_KEY --env production`); preview keeps `TURNSTILE_MODE=off`
  until its widget hostname is registered.

## 11. As built — M2 (written 2026-12-09, nothing created)

Build mode: no Cloudflare resource was created. `wrangler.jsonc` declares
what M8 needs: `DOCS_BUCKET` (`pamet-domu-docs-preview` / `pamet-domu-docs`,
EU jurisdiction; Miniflare `pamet-domu-docs-local` locally), `RL_UPLOAD`, the
`AI` binding (Workers AI `bge-m3`, preview and production only), vars
`R2_UPLOAD_MODE`, `R2_BUCKET`, `R2_JURISDICTION`, `EMBEDDINGS`, `CLAUDE_MODE`,
`AI_TRANSCRIBE`, `AI_MODEL_*`, monthly AI limits, and placeholders
**TODO(user)** for `R2_ACCOUNT_ID` and the AI Gateway URL's account id.
Before the M8 deploy: the two buckets with CORS, one bucket-scoped R2 token
per bucket (secrets `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`), an
authenticated AI Gateway `pamet-domu` with payload logging off (secret
`AI_GATEWAY_TOKEN`), `ANTHROPIC_API_KEY`, and the three M2 migrations on Neon.
Until the R2 secrets exist, uploads answer "unavailable"; until the Claude
secrets exist, ingestion classifies by rules and skips transcription.

## 10. As built — M1 finishing pass (2026-12-09)

| Resource | Change |
|---|---|
| Worker `pamet-domu-preview` | M1 code with the design-review fixes deployed from local `main` (versions `84aed4aa`, `8d2f0244`, `7e693248`); the Neon `preview` branch has the three M1 migrations |
| Var `MCP_OAUTH` | new, `"off"` in every environment: the OAuth server and `/mcp` stay unmounted until migration `20261208200000_oauth_provider` is on Neon (M6) |
| Neon branch `preview` | still without `20261208200000_oauth_provider` (applied out of band after push and green CI) |

## 9. As built — M1 (2026-12-08)

| Resource | Change |
|---|---|
| Worker `pamet-domu-preview` | **code unchanged (still M0)**: the M1 migrations must reach the Neon `preview` branch first (from `main` after green CI), then the deploy. New config waiting in `wrangler.jsonc`: `RL_SIGNIN` (namespace 2106), `TURNSTILE_MODE=off` |
| Preview secrets | added `BETTER_AUTH_SECRET` (generated) and `DATABASE_URL_AUTH` (Neon pooled, `auth_svc`, password from M0); values only in `.dev.vars.preview`. `wrangler secret bulk` re-deployed the M0 code with them (health check still `db: up`) |
| Neon branch `preview` | **not migrated in M1** — still at the M0 foundation migration |
| Turnstile widget | still **TODO(user)** |

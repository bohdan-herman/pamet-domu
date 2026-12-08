# Paměť domu — performance measurements

Real numbers only, newest milestone first. Targets: architecture § 12.
Load tests (k6, M8.2) will be added here.

## M0 baseline — 2026-12-08, preview Worker `pamet-domu-preview`

Setup: Workers Paid (verified read-only on the account: subscription
`workers_paid`, state Paid), placement `aws:eu-central-1`, Neon Postgres 17
branch `preview` (Frankfurt) through the Neon pooler as `app_user`. Client in
Prague. Code at the M0 commits.

### CPU time per invocation (Workers tail, `cpuTime`)

| Route / handler | n | p50 | p95 | max | Notes |
|---|---|---|---|---|---|
| `GET /cs` (SSR, landing) | 37 | 25 ms | 358 ms | 363 ms | p95/max are cold isolates (module evaluation) |
| `GET /en` (SSR, landing) | 38 | 24 ms | 205 ms | 305 ms | same |
| `GET /api/health` via Neon pooler | 38 | 19 ms | 44 ms | 189 ms | signed job context, one transaction; first cold call 442 ms |
| `GET /api/health` via Hyperdrive (spike) | 13 | 15 ms | 46 ms | 46 ms | wall p50 51 ms vs 105 ms through the pooler |
| `POST /api/admin/diagnostics/context` | 265 | 73 ms | 396 ms | 610 ms | 200 concurrent calls, many cold isolates |
| `queue()` — 20-page text PDF, `unpdf` | 3 | 87–113 ms | — | 439 ms | 102,829 characters; 439 ms = cold start + two PDFs in one batch |
| `queue()` — retry of a failing message | 6 | 0 ms | — | 113 ms | |

Worker startup time 191 ms (wrangler). Upload 15.6 MB, **3.9 MiB gzip**
(budget 5 MiB in CI) after excluding the Prisma CLI from output tracing; it
was 49 MB / 15.6 MiB gzip before (every engine and query compiler of every
database).

**Sizing:** warm requests fit the Free plan's 10 ms nowhere: SSR ≈ 25 ms,
health ≈ 19 ms, and cold starts reach 0.4–0.6 s. Workers Paid (ADR 0002) is
required. `limits.cpu_ms = 5000`: room for a 200-page parse (≈ 1.1 s by
linear extrapolation) plus a cold start, and a runaway loop stops at a sixth
of the 30 s default. Revisit in M2 with the real seed PDFs.

pdf.js logs `Unable to load font data` for the base-14 font of the synthetic
probe PDF; text extraction is complete. M2 decides whether to bundle the
standard font data.

### Lighthouse (mobile, simulated 4G, Lighthouse 13.7.0, 3 runs each)

| Page | Performance | Accessibility | Best practices | SEO | LCP | TBT | CLS | TTFB |
|---|---|---|---|---|---|---|---|---|
| `/cs` | 99–100 | 100 | 100 | 100 | 0.92–0.95 s | 6–103 ms | 0 | 41–174 ms |
| `/en` | 100 | 100 | 100 | 100 | 0.92–0.94 s | 4–6 ms | 0 | 62–103 ms |

Target LCP ≤ 2.5 s (≤ 2.0 s for the landing in M7): met.

### JavaScript per route (gzip, measured in the browser)

| Route | Initial JS | Budget |
|---|---|---|
| `/cs` | 139 KB | 145 KB (`tests/e2e/budgets.spec.ts`) |

The landing page has no interactive component, so 139 KB is the **floor of
Next.js 16.5 + React 19.3** (react-dom 72 KB, Next.js runtime 47 KB, the
rest router and Turbopack runtime). Rendering `NextIntlClientProvider` in the
root layout added 12.5 KB; it was removed (client strings come from the
server as props; the error boundary reads `system.json`).

**Open item for the architect:** the `/ask` budget of 130 KB (architecture
§ 12) is below this floor and cannot be met as written. Proposal: budget
routes as *floor + feature JS* (e.g. `/ask` ≤ floor + 40 KB) and keep the
absolute numbers for `/b/:id` (150 KB) and `/documents` (170 KB).

### Context isolation through the pool (M0.5, ADR 0004 T4)

`pnpm check:context-isolation 200` against the deployed preview, two users
alternating, each request one signed-context transaction with a 20 ms sleep:

| Path | Runs × requests | Mismatches | Errors | Latency p50 / p95 (client, Prague) |
|---|---|---|---|---|
| Neon pooler (PgBouncer, transaction mode) | 4 × 200 | 0 | 0 | 1.0–1.7 s / 2.1–2.5 s |
| Hyperdrive, caching disabled | 5 × 200 (3 during rollout, mixed) | 0 | 0 | 0.57–1.7 s / 2.2–2.7 s |
| Hyperdrive, caching **enabled** (negative control) | 2 × 200 | 0 | 0 | 0.53–0.77 s / 2.0–2.1 s |

Latency here is dominated by 200 simultaneous cold isolates each opening a
new TLS connection; it is a correctness test, not a latency benchmark.

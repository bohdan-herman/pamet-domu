# Paměť domu — performance measurements

Real numbers only, newest milestone first. Targets: architecture § 12.
Load tests (k6, M8.2) will be added here.

## M8 final fix pass — 2026-12-17 (local Worker, Docker Postgres 17)

After the fixes for the three independent re-checks:

- **Worker upload: 6,068 KiB gzip** (25,176 KiB raw), budget 7,168 KiB
  (`pnpm check:worker-size`); +2 KiB since the fix pass.
- **size-limit:** framework floor 134.18 kB (limit 137 kB); all client
  chunks without polyfills 423.22 kB (limit 430 kB), +0.44 kB (the review
  page's J / K listener, the inspections pending line).
- **Client JS per route:** every route inside its budget in
  `tests/e2e/budgets.spec.ts`.
- **Suites:** unit 565, DB + integration + canaries 499, QA 170, the four
  free evals, Playwright 78 (desktop + phone, no retries), drift empty —
  all green.
- **Search:** both searches now fold diacritics over at most 8 words with
  one `bool_and(… like …)` per row (drive titles, resolutions); on the
  seed corpus that is a scan of a few dozen rows per building, so no index
  was added. Revisit with a trigram index if a building's register grows
  past a few thousand rows.

## M8 fix pass — 2026-12-17 (local Worker, Docker Postgres 17)

After the fixes for the M8 security, design and QA reviews:

- **Worker upload: 6,066 KiB gzip** (25,166 KiB raw), budget 7,168 KiB
  (`pnpm check:worker-size`); +15 KiB since step 1.
- **size-limit:** framework floor 134.18 kB (limit 137 kB); all client
  chunks without polyfills 422.78 kB (limit 430 kB).
- **Client JS per route:** every route inside its budget in
  `tests/e2e/budgets.spec.ts`. The building home had reached 150.1 KB
  against floor + 10 = 150 KB once the design pass added visibility marks
  to the deadline rows (three lucide icons in the list's client bundle);
  the marks are now rendered on the server and passed in as nodes
  (`src/features/deadlines/labels.ts`), which brought it back under.
- **Ingestion:** running headers, footers and page numbers are dropped
  from page text (`stripPageFurniture`), one regex pass per page; on the
  free retrieval eval recall@8 stays 0.928 and MRR moves 0.689 → 0.698.

## M8 — 2026-12-16, verification (local Worker, Docker Postgres 17)

Measured on `feat/build` with `pnpm build:worker`, served by `wrangler dev`
on :8792; JavaScript per route by the Playwright measurement in
`tests/e2e/budgets.spec.ts` (gzip of every first-party script a fresh
browser context loads, plus late chunks within 1.5 s).

### Worker upload: budget 7 MiB gzip (user decision 2026-12-15)

- **6,051 KiB gzip** (25,089 KiB raw) after the M8 fixes; 6,032 KiB after
  M7. The 5 MiB cap was our own startup-time guard, not a platform limit:
  Workers Paid (ADR 0002) allows 10 MiB gzip. What weighs is listed under
  M6 below: server-side pdf.js through `unpdf` (≈ 0.7 MiB gzip), the
  traced `pdfjs-dist` wasm, the Prisma query compiler wasm and Better Auth
  with the OAuth plugins. The user chose to raise the budget to **7 MiB**
  (`scripts/check-worker-size.ts`, CI step "Worker upload ≤ 7 MiB gzip",
  ADR 0001 § Changed 2026-12-15) rather than split ingestion into a second
  Worker now. The options that would bring it back under 5 MiB stay as
  listed under M6 (a queue-only ingestion Worker first, ≈ 1 MiB). Cold
  start on preview is re-measured with the deploy (M8.4).

### Client JavaScript per route

Budget = framework floor (140 KB) + feature JS; enforced per route by
`tests/e2e/budgets.spec.ts`, now covering every page type.

| Route | M7 (before) | M8 (after) | Budget | What changed |
|---|---|---|---|---|
| `/cs` landing | 146.6 | 147.0 | floor + **8** (was 5) | see below |
| `/cs/sign-in`, `/cs/sign-up` | 148.2 | 148.2 | floor + 20 | — |
| `/cs/invite` | 147.2 | 147.3 | floor + 15 | — |
| `/b/:id` home | 205.2 | 148.9 | floor + 10 | deadline row menu on demand |
| `…/ask` | 188.0 | 159.9 | floor + 25 (was 40) | escalation sheet on demand |
| `…/documents` (empty drive) | 178.1 | 149.2 | floor + 12 (was 30) | upload sheet on demand |
| `…/inbox` | 216.4 | 155.2 | floor + 18 (new) | pickers, filter, sheets, send confirmation on demand |
| `…/inbox/announcements` | 178.1 | 148.4 | floor + 10 (new) | announcement sheet, discard confirmation on demand |
| `…/deadlines` | 205.2 | 149.6 | floor + 12 (new) | row menu on demand |
| `…/review`, `…/registers/*` | 146.7 | 144.5 | floor + 8 (new) | demo chrome out of the layout |
| `…/settings/units` | 147.9 | 147.1 | floor + 15 | — |
| `…/settings/members` | 202.5 | 146.2 | floor + 10 (was 60) | member menu on demand |
| `…/settings/invites` | 205.8 | 146.4 | floor + 10 (was 65) | invite sheet, revoke menu on demand |
| `…/settings/connections` | 172.7 | 147.7 | floor + 10 (new) | disconnect confirmation on demand |

What did it:

- **Base UI overlays load on first use** (`src/components/ui/on-demand.tsx`).
  Menu and Popover with floating-ui are ≈ 29 KB gzip, Dialog and
  AlertDialog ≈ 24 KB; M2–M6 had put one or both into the initial JS of
  nine page types. A plain button that looks and reads like the trigger
  starts the download on hover or focus; the press renders the overlay,
  whose Base UI trigger takes the button's place and is pressed once, so
  it opens and moves focus as it always did. The plain button sits
  outside any Suspense boundary, so it hydrates with the page and a press
  right after load is not lost. ESLint allows `@base-ui/*` only in
  `*-popup.tsx` / `*-sheet.tsx` modules.
- **Demo chrome only in demo copies**: the strip and persona rows were in
  the building layout's chunk for every building (≈ 3 KB).
- **The landing budget rises from 5 to 8 KB**, the only increase. M7 added
  its one island, "Vyzkoušet demo" (Turnstile flow, slow, offline and
  error states): ≈ 4 KB of its own. The other ≈ 3 KB are the header's
  `LocaleSwitch`, `SignInLink` and `next/link`, which Turbopack repeats in
  the page chunk although the error boundary's chunk on every page
  already carries them. Loading the Turnstile wrapper lazily saved 0.2 KB
  and was not kept.

The framework floor itself (the six `rootMainFiles`: React DOM, the
Next.js runtime, Turbopack's loader) is **131.3 KB** in the browser, the
error boundary and not-found chunks 8.5 KB more: 139.8 KB, as in M1.

### The size-limit guards (`.size-limit.mjs`)

The single "all client chunks ≤ 280 KB" guard measured 368.5 KB after M7
and 453 KB once overlays loaded on demand, while every route got lighter:
the sum stopped meaning anything users download. Turbopack emits an
on-demand module into the async chunk group of each route that imports
it (the announcement sheet three times, the new-request sheet three
times), and the app grew from 8 routes in M1 to about 30. Its 38.7 KB
`nomodule` polyfill chunk is never fetched by a browser with ES modules.
The guards now are:

| Guard | Measured | Limit |
|---|---|---|
| Framework floor: `rootMainFiles` (size-limit's gzip) | 134.2 kB | 137 kB |
| All client chunks except the `nomodule` polyfills (regression guard against a heavy dependency) | 414.3 kB | 430 kB |

What one route downloads is the per-route budget above, which is the
number the architecture's NFRs are about.

### Retrieval under RLS: the FTS index is not used

`EXPLAIN ANALYZE` of the hybrid query as `app_user` (the RLS role) shows a
sequential scan of `chunks` filtered by building for the full-text branch:
`ts_match_vq` (`@@`) is not `LEAKPROOF`, so Postgres may not evaluate it
before the row-level policy and cannot use `chunks_tsv_gin`. As the owner
(no RLS) the index is used. At the seed scale (5,000 chunks in the test
building) the whole query takes 35 ms locally, inside the architecture's
"p95 ≤ 150 ms at 5 K chunks per building" (§ 12), which the test now
asserts instead of the index (`tests/db/retrieval.test.ts`). Like the
exact vector scan (ADR 0009), the FTS branch grows linearly with a
building's chunks. Open decision for the architect: drop the unused GIN
index (it costs every insert) or make the match usable under RLS (a
`LEAKPROOF` wrapper needs a superuser, which Neon does not give).

## M7 — 2026-12-15, written in build mode (local rehearsal)

- **Worker upload: 6,032.03 KiB gzip (25,013 KiB raw), +40.3 KiB over M6's
  5,991.75 KiB** (`pnpm build:worker && pnpm check:worker-size`, after the
  pdf.js build fix `2f81602`, which is also the M6 baseline). M7 adds the
  demo plugin, the demo and admin routes, the job dispatcher and the
  landing. The 5,120 KiB cap is unchanged and still exceeded; M8 decides
  (options under M6 below).
- **Client JS:** the landing's only island (`TryDemo` with the Turnstile
  loader) is one 7.3 KB gzip chunk; the demo strip and persona rows 7.1 KB
  gzip (in the building layout and the picker). The all-chunks size-limit
  guard reads 368.5 KB of 280 KB; it was already past its limit after
  M3–M6 and is re-measured in M8 with the per-route budgets.
- **Rehearsal (M7.5), local, real Worker** (`wrangler dev` on :8792 after
  `build:worker`, Docker Postgres, Miniflare R2, Claude off, fake
  embeddings; phone viewport 375 × 812 in the desktop app's browser):
  - Landing `/cs`: TTFB 18–26 ms warm (315 ms first hit), LCP 208 ms (the
    lede paragraph), 32.8 KB HTML.
  - "Vyzkoušet demo" → Turnstile (Cloudflare test key) → `POST
    /api/demo/start`: **1.2 s and 2.5 s** on the Worker (Turnstile
    siteverify, three persona users, the clone of 15 documents / 26 chunks /
    209 fields / 10 deadlines, the session); 0.6–1.0 s warm on `next dev`
    without the browser. Design allows 2–5 s; clone target p95 ≤ 3 s holds
    locally, to be re-measured on preview against Neon.
  - Persona picker 36–40 ms; Jana → home → Ask: the first answer (stub
    model) 102 ms server time; persona switch server action 124–135 ms plus
    one full page load.
  - Cold link → first answer locally ≈ 10 s of wall time, most of it the
    rehearser; target "under 30 s" holds. The live-model answer quality and
    the "same question, different evidence" sources need real embeddings
    (fake embeddings retrieve by hash, so Jana's local answer cited the house
    rules, not resolution 4); measured on preview after the remote
    `seed:demo` (operator step).
  - Expired copy → `/cs/demo/expired` (307); `POST /api/admin/jobs`
    `purge_demo` removed it with its persona users in 285 ms.
- **Storage per copy:** ≈ 340 KB of row data (documents, pages, chunks with
  `halfvec(1024)`, fields, deadlines, units, steps) before index overhead —
  far under the 10 MB acceptance figure; R2 objects are shared with the
  template, not copied.
- **Found and fixed in the rehearsal:** the phone demo button was not full
  width (04-screens § 1), and the "Teď jste …" notice and the strip text
  did not fit on one 375 px line (the notice now replaces the text for its
  five seconds).

## M6 — 2026-12-15, written in build mode (Worker size measured)

- **Worker upload: 5,991.65 KiB gzip — over the 5,120 KiB budget by
  ≈ 872 KiB.** Measured with `pnpm build:worker && pnpm check:worker-size`
  (wrangler dry run, preview env) on `feat/build` after M6, and on the last
  M5 commit for comparison: **5,948 KiB before M6**, so M6 adds ≈ 44 KiB
  (the CIMD plugin, the eight tools, the connections page). The budget was
  already exceeded by M2–M5, which nobody measured in build mode. The cap
  is not raised; M8 decides. What weighs (gzip of the server chunks):
  server-side pdf.js through `unpdf` for text extraction (M2) ≈ 0.7 MiB in
  five chunks (`pdfjs.mjs` 413 KiB, openjpeg and jbig2 with their no-wasm
  fallbacks), `pdfjs-dist`'s wasm traced into the upload (quickjs-eval,
  openjpeg, jbig2, qcms: 0.9 MiB raw), the Prisma query compiler wasm
  (3.4 MiB raw), and Better Auth with the OAuth plugins, which appears in two
  chunks (the route-handler graph and the SSR graph, 68 + 166 KiB). Options for M8, in
  order of payoff:
  1. Move PDF text extraction out of the Worker: a second Worker (queue
     consumer only) that holds `unpdf`, or Workers AI `toMarkdown` for PDFs;
     the web Worker then drops ≈ 1 MiB gzip.
  2. Exclude the traced `pdfjs-dist/wasm/*` (the client viewer loads pdf.js
     from `/public/pdfjs`; the server never needs those files) through
     `outputFileTracingExcludes`.
  3. Keep Better Auth out of the SSR graph (pages reach it only through
     server actions and `session.ts`), so it is bundled once (to be confirmed with the
     build's metafile).
  4. Only if the above is not enough: Workers Paid allows 10 MiB gzip;
     the 5 MiB budget is ours (startup time), so raising it needs a
     measured cold start and the user's OK.
- **Build blocker found (M2, not M6):** `pnpm build:worker` fails on
  `feat/build` with `Could not resolve "/pdfjs/pdf.min.mjs"`: Turbopack
  inlines the constant into the SSR chunk of `pdf-viewer.tsx`, and
  OpenNext's esbuild pass tries to resolve the absolute path. The sizes
  above were measured with a local, uncommitted one-line change
  (`import(new URL(PDFJS_URL, window.location.origin).href)`, which leaves
  the specifier opaque to the bundler); M8 fixes it in M2's component.
- **MCP request path.** One token verification in-process (JWKS from the
  database), one rate-limit call, one transaction for membership +
  connection (an `update … returning` that also counts the call), then the
  tool's DAL call under `withUser` — two transactions per tool call. M8
  measures `search` p95 on preview (target ≤ 500 ms) once MCP is on there.
- **Results** are capped at 20,000 characters by construction (lists cut
  at an item boundary, `fetch` text at 16,000 characters), asserted in
  `tests/unit/mcp/{results,handler}.test.ts`.

## M5 — 2026-12-14, written in build mode (nothing measured yet)

No measurement in M5 (build mode: M8 measures). What the code does for the
budgets, and what M8 has to check:

- **Every building page** now counts the viewer's unread requests in the
  layout (one indexed statement in parallel with the translations, for the
  navigation badge). M8 measures its cost on preview; if it shows in the
  server render, it moves into the page that needs it or gets a short
  per-user cache tag invalidated by the inbox actions.
- **`/inbox` list.** Keyset on `(last_activity_at, id)`, 20 rows a page,
  unread from a join on `request_reads`, the snippet from the first
  message. Target p95 ≤ 300 ms at 1,000 requests: M8 seeds 1,000 requests
  and records `EXPLAIN ANALYZE` next to the indexes it relies on
  (`requests (building_id, status, last_activity_at desc)` for the board,
  `requests (author_id, last_activity_at desc)` for owners). The board's
  "all statuses" view has no status-free index; M8 decides from the plan.
- **Client JS.** The inbox shell, list, thread controls, reply composer,
  new-request and announcement dialogs are client leaves; they use Base UI
  Menu, Popover and Dialog (already in the bundle from earlier milestones)
  and no new dependency. The home adds a small ask box client leaf. The
  all-chunks guard (280 KB) and `/inbox` LCP ≤ 2.5 s mobile are re-measured
  in M8; any change of the guard is explained here.
- **Worker upload.** No new server dependency (the draft reuses the chat
  model and SSE helpers); `pnpm check:worker-size` is re-run in M8.
- **Model calls.** A draft retrieves once as the board, sends ≤ 6 recent
  messages (≤ 2,000 characters of query) and streams; it holds no
  transaction across the call. Live cost per draft comes from M8 with
  approval.

## M4 — 2026-12-14, written in build mode (nothing measured yet)

No measurement in M4 (build mode: M8 measures). What the code does for the
budgets:

- **Worker upload.** The gold labels (`seed-corpus/labels.json`, 59.5 KB,
  6.6 KB gzip) are bundled server-side: they stand in for pass 1 when
  Claude is off (local, e2e, demo without a key) and are the eval's ground
  truth. No new dependency; the verifier is plain TypeScript. The Worker's
  5 MiB gzip guard (`pnpm check:worker-size`) is re-checked in M8; if the
  labels push it over, they move behind a dynamic import or out of the
  production bundle (`CLAUDE_MODE=live` never reads them).
- **Client JS.** The review list, the deadline list, the manual deadline
  form and the supersession prompt are client leaves of their own routes;
  the registers are server-rendered with no client code. The building home
  now loads the deadline list (optimistic "Hotovo" with undo), so the home
  route grows by that component; the all-chunks guard (280 KB) is
  re-measured in M8 and any change is explained here.
- **Queries.** Every review action re-derives one document's rows in its
  transaction (upsert by `(document_id, entity_key)`; a document has tens
  of fields). The review queue is one grouped statement (`limit 200`);
  registers read with `take: 500` and indexes on `(building_id, …)`. The
  review page p95 with 200 pending fields (target ≤ 300 ms) is an M8
  measurement.
- **Model calls.** Pass 2 runs only for unverified fields (≤ 12 per
  document) against a cached document block; the batch path (half price)
  is off until M8. Cost per 6-page document per model comes from the live
  extraction eval (`pnpm eval:extraction`, needs approval).

## M3 — 2026-12-14, written in build mode (nothing measured yet)

No measurement in M3 (build mode: M8 measures). What the code does for the
budgets:

- **`/ask` JS.** The roadmap's 130 KB gzip is below the framework floor
  (140 KB, M0), so `tests/e2e/budgets.spec.ts` checks `/ask` at floor + 40 KB,
  as proposed for the architect below (M0). The client gets the streaming
  view, the source panel and the restricted Markdown renderer (no Markdown
  library); the Anthropic SDK is server-only. The all-chunks guard stays
  280 KB (≈ 276.9 KB after M2): M3 adds client code, so it may need to move
  in M8 — the reason will be written here if it does.
- **Worker upload.** No new server dependency; the SDK was already in the
  bundle in M2. The chat streams from inside the request and keeps no
  transaction open across the model call (two short `withUser`
  transactions: retrieval, then persistence).
- **Retrieval.** One statement per question: exact cosine over the
  building's chunks (no ANN index; ADR 0009, exact at this scale) and FTS on
  the generated `tsv`, each branch limited to 40 before fusion. The
  `EXPLAIN ANALYZE` test in `tests/db/retrieval.test.ts` seeds 5,000 chunks
  and asserts the plan uses `chunks_tsv_gin` and runs under 150 ms locally;
  the p95 on Neon and the first-token p95 (≤ 3.5 s) are M8 measurements on
  preview.

## M2 — 2026-12-09, written in build mode (nothing measured yet)

No measurement in M2 (build mode: M8 measures). What the code does for the
budgets carried over:

- **Worker upload (≈ 4.84 of 5 MiB gzip after M1).** `worker.ts` gained no
  heavy imports: queue and cron work is an internal POST into the app
  handler, so Prisma and the data layer are not bundled twice. New in the
  app bundle: `unpdf` (dynamically imported by the text step only),
  `@anthropic-ai/sdk`, `aws4fetch`. The browser's `pdfjs-dist` is **not**
  bundled: `scripts/copy-pdfjs.ts` (postinstall) copies `pdf.min.mjs` and
  its worker to `public/pdfjs/`, a static asset loaded with a runtime
  `import()` only by the viewer. Risk for M8: `unpdf` + the SDK may push the
  Worker past 5 MiB; the fallback is lazy-importing the SDK as well. Budget
  unchanged.
- **Client JS (≈ 276.9 of 280 KB, size-limit).** The drive adds a Base UI
  Dialog (board only, already used by invites) and small client leaves
  (list paging, tracker, controls); the viewer's pdf.js is outside the
  bundle. `/documents` e2e budget: floor 140 + 30 KB (roadmap: ≤ 170 KB).
  Budget unchanged; to be measured in M8.
- **Members page (p95 ≈ 0.9–1.5 s vs 300 ms).** `requireMember()` now loads
  the membership, the building summary and the viewer's building count in
  one `withUser()` transaction (`findMemberContext`) instead of three, and
  the layout, home page, titles and actions reuse `viewer.building`. Each
  pooled transaction costs ≈ 0.1 s on preview, so this should remove about
  0.2 s; re-measure in M8. The drive and document pages follow the same
  rule: one transaction for everything a page needs (`loadDrive`,
  `getDocumentDetail`).

## M1 finishing pass — 2026-12-09, preview Worker `pamet-domu-preview`

Code: the M1 design-review fixes and the inert M1.7 spike, preview versions
`8d2f0244` and `7e693248` (the latter reuses a request's database
connections). Placement confirmed: `cf-placement: local-FRA`. Neon branch
`preview` through the pooler, no Hyperdrive. Numbers from `wrangler tail`
(`wallTime`, `cpuTime` per invocation); client in Prague. Throwaway data:
a board member, an owner, a 48-unit building (`@test.invalid`).

### Members page server render (target ≤ 300 ms p95) — not met

| Version | n | wall p50 / p95 | CPU p50 / p95 | client wall p50 / p95 |
|---|---|---|---|---|
| `8d2f0244`, a new connection per transaction (`maxUses: 1`) | 85 | 712 / 910 ms | 167 / 333 ms | 855 / 1,025 ms |
| `7e693248`, connections reused within the request | 51 | 708 / 1,463 ms | 139 / 865 ms | 757 / 987 ms |

For scale, on the same version: `GET /api/health` (one `withJob`
transaction on a new connection) wall p50 132 ms, CPU 39 ms; the landing
page signed out 50 ms, signed in (one session lookup on `auth_svc`) 199 ms.
So every new pooler connection costs ≈ 0.1 s and the members page — the
session on `auth_svc`, then guard, building summary and list on `app_user`
— lands at ≈ 0.7 s. Reusing connections within the request cut CPU, not
wall time, which points at the per-transaction round trips and the
session check rather than at the handshakes alone. Carried into M2:
Hyperdrive on preview (the M0 spike measured health at half the wall
time), fewer transactions per page (guard + summary + list in one
`withUser`), a `Server-Timing` breakdown. The local number (35/43 ms) shows
the render itself is cheap.

### Password hashing on Workers (scrypt, N = 16384, r = 16)

| Request | n | CPU p50 / p95 | wall p50 / p95 |
|---|---|---|---|
| sign-in, wrong password (scrypt verify, no session) | 6 | 197 / 320 ms | 281 / 469 ms |
| sign-in, success (verify + session + the redirected page) | 6 | 242 / 475 ms | 1,081 / 1,691 ms |
| sign-up (hash + user + session) | 4 | 252 / 524 ms | 1,050 / 1,230 ms |

≈ 0.15–0.2 s CPU per hash: fine on Workers Paid (`limits.cpu_ms` 5,000),
impossible on Free (10 ms), as ADR 0006 assumed.

### JavaScript per route after the review fixes (gzip, first-party)

| Route | Initial JS | Budget | Change |
|---|---|---|---|
| `/cs` landing | 144.2 KB | floor + 5 | language switch keeps the page, sign-in link |
| `/cs/sign-in`, `/cs/sign-up` | 148.1 KB | floor + 20 | spinner, focus on the first error |
| `/cs/invite` | 147.2 KB | floor + 15 | loading line for QR links |
| `/b/:id` home | 144.5 KB | floor + 10 | account menu is a native popover: no JS |
| `…/settings/units` | 146.9 KB | floor + 15 | line-error list |
| `…/settings/invites` | 201.4 KB | floor + **65** (was 40) | Base UI Menu + AlertDialog joined the Dialog: phone row menu and revoke confirmation (review M-5, m-3) |
| `…/settings/members` | 198.1 KB | floor + 60 | toasts hand-rolled (Base UI Toast pushed it over 200 KB) |

All client chunks: 276.9 KB of the 280 KB size-limit guard. Worker upload
**4.84 MiB gzip** of 5 MiB: the M1.7 OAuth server, `jwt()` and the MCP
SDK added ≈ 0.56 MiB (ajv kept out by aliasing the SDK's shims). Both
budgets are tight before M2: the overlays can load on first interaction,
and the MCP code can be trimmed or split in M6.

## M1 — 2026-12-08, local Worker (wrangler dev) + Docker Postgres 17

Measured before the M1 code reached preview; the preview numbers are in
the section above.

### JavaScript per route (gzip, first-party, fresh cache)

Budget = framework floor (140 KB) + feature JS (architecture § 12, amended
in M1); enforced per route by `tests/e2e/budgets.spec.ts`.

| Route | Initial JS | Feature JS | Budget | What the feature JS is |
|---|---|---|---|---|
| `/cs` landing | 142.8 KB | ≈ 3 | floor + 5 | links, the error boundary with the site chrome |
| `/cs/sign-in`, `/cs/sign-up` | 146.9 KB | ≈ 7 | floor + 20 | forms (`useActionState`), password toggle, Turnstile loader; Cloudflare's own script is third-party and not counted |
| `/cs/invite` | 145.9 KB | ≈ 6 | floor + 15 | code form |
| `/b/:id` home | 144.0 KB | ≈ 4 | floor + 10 | navigation links |
| `…/settings/units` | 145.9 KB | ≈ 6 | floor + 15 | bulk-add form |
| `…/settings/invites` | 172.4 KB | ≈ 32 | floor + 40 | Base UI Dialog (sheet), invite form |
| `…/settings/members` | 197.3 KB | ≈ 57 | floor + 60 | Base UI Menu (floating-ui) + AlertDialog |

ADR 0012 verification: Dialog costs ≈ 25 KB and Menu + AlertDialog ≈ 50 KB
gzip on first use. Both sit on board-only settings pages; owner-facing pages
stay within floor + 10 KB. Loading the overlays on first interaction is the
lever if a budget gets tight. All client chunks together: 264 KB
(size-limit guard 280 KB). Worker upload: 17.3 MiB, **4.28 MiB gzip**
(budget 5 MiB; Better Auth added ≈ 0.4 MiB).

### withUser() overhead

`pnpm measure:with-user` on one warm `app_user` connection: the signed
context costs three statements (`BEGIN`, `set_config`, `COMMIT`) around the
query — Prisma's interactive transaction cannot fold `BEGIN` and
`set_config` into one round trip.

| Database (client location) | bare query p50 / p95 | inside `withUser()` p50 / p95 | overhead p50 |
|---|---|---|---|
| Docker, local | 0.18 / 0.28 ms | 0.70 / 1.10 ms | 0.5 ms |
| Neon `preview` pooler, from Prague (≈ 12 ms RTT) | 11.7 / 13.8 ms | 47.1 / 52.5 ms | 35 ms = 3 RTT |

From the Worker, placed in `aws:eu-central-1` next to Neon, a round trip is
≈ 1–2 ms (M0 health check), so the expected overhead there is ≈ 3–6 ms.

### Members page server render

Local Worker (`wrangler dev`, Docker), 40 sequential requests with a
session: **p50 35 ms, p95 43 ms** (session lookup on `auth_svc` + guard
transaction + page transaction). Target ≤ 300 ms p95 on preview: to be
measured after the M1 deploy.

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

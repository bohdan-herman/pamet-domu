# 0001 — Host Next.js 16 on Cloudflare Workers through OpenNext, as one Worker

- Status: accepted (2026-12-08)
- Date: 2026-12-08
- Deciders: author (gate), idea-architect

## Context

The project fixes Next.js 16 (App Router), React 19 and Cloudflare as the
hosting platform. The app needs: server-rendered pages, server actions, a
streaming chat endpoint, an MCP endpoint with OAuth metadata routes, a queue
consumer for document processing and one scheduled job. Long work must not run
in a request (Workers CPU limits: 10 ms Free, 30 s default / 5 min Paid —
[limits](https://developers.cloudflare.com/workers/platform/limits/)).

Facts checked on 2026-12-08:

- `@opennextjs/cloudflare` 1.20.20 supports Next `>=16.4.5`
  ([OpenNext](https://opennext.js.org/cloudflare)).
- A custom worker entry can re-export the OpenNext `fetch` handler and add
  other handlers; the docs show `scheduled()` and say "another type of handler"
  ([custom worker](https://opennext.js.org/cloudflare/howtos/custom-worker)).
- Next 16's `proxy.ts` always runs on Node; OpenNext supports it only
  experimentally (since 1.20.3), and Cloudflare's own page says Node middleware
  is "not yet supported" ([Next proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)).
- Cloudflare now recommends **vinext** (beta) for *new* Next.js apps and
  OpenNext for existing ones.
- The worker size limit is now 64 MiB uncompressed on both plans
  (changelog 2026-09-04); the 3/10 MiB note in OpenNext docs is stale.

## Decision drivers

Matches the target stack (Next.js 16); one deployable; stable over novel;
long work outside requests; portable to AWS.

## Considered options

1. **Next.js via OpenNext, one Worker** exporting `fetch` (OpenNext), `queue`
   and `scheduled`; MCP and OAuth routes are Next route handlers.
2. Next.js via OpenNext for the UI + a **separate Worker** for API/MCP/queue
   sharing `src/server` through a workspace package.
3. **vinext** (Vite-based reimplementation of the Next.js API).
4. Cloudflare Pages / static export + a separate API Worker.

## Decision

Option 1. One Worker named `pamet-domu` with `main = worker.ts`:

```ts
// worker.ts (sketch)
import handler from "./.open-next/worker.js";
import { handleQueue } from "./src/server/ingest/consumer";
import { handleScheduled } from "./src/server/jobs/scheduled";
export default {
  fetch: handler.fetch,
  queue: handleQueue,
  scheduled: handleScheduled,
} satisfies ExportedHandler<CloudflareEnv>;
```

Rules that follow:

- **No `proxy.ts`** in the MVP. Auth checks live in the DAL, server components,
  route handlers and server actions (Next's own guidance is not to rely on
  middleware for authorisation). Locale is a URL segment (`/cs`, `/en`); `/`
  redirects by `Accept-Language` in a route handler.
- No ISR / incremental cache in the MVP (everything is personalised), so no
  D1 / Durable Object cache bindings are needed. `images.unoptimized = true`.
- `nodejs_compat` and a 2026 compatibility date; `global_fetch_strictly_public`
  (also needed for CIMD fetching).
- Placement hint `aws:eu-central-1` so the fetch handler runs next to Neon.

## Consequences

- Good: one build, one deploy, one set of bindings; MCP shares the exact DAL
  and RLS path with the web app; the queue consumer reuses the same modules.
- Good: Next.js 16 App Router — a mainstream, well-documented React framework.
- Bad: the whole app shares one CPU limit profile; a heavy SSR route and a
  heavy queue step compete for the same plan decision (ADR 0002).
- Bad: OpenNext is now in maintenance-recommended status at Cloudflare; a
  future migration to vinext may be needed.
- Risk: `queue()` beside the OpenNext handler is not explicitly documented.

## Fallback

If `queue()` or bundle behaviour misbehaves in M0: option 2 — a small
`pamet-domu-jobs` Worker (queue + cron) importing the same `src/server`
modules; the Next.js Worker only produces messages. If OpenNext blocks a
needed Next 16 feature, evaluate vinext on a branch, not in the MVP.

## Links

- https://opennext.js.org/cloudflare
- https://opennext.js.org/cloudflare/howtos/custom-worker
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/configuration/placement/
- https://nextjs.org/docs/app/api-reference/file-conventions/proxy

## As built — M0 (2026-12-08)

Versions: Next.js 16.5.1, React 19.3.1, `@opennextjs/cloudflare` 1.20.20,
wrangler 4.171.1, Turbopack builds.

- **Queue spike: passed.** On preview, a message sent from a route handler
  (`INGEST_QUEUE.send`) is consumed by `queue()` of the same Worker; a
  message that throws is retried (`max_retries: 5`, six attempts) and then
  written to `pamet-domu-ingest-preview-dlq` (queue analytics: one
  `WriteMessage`, backlog 1). The fallback (a separate jobs Worker) is not
  needed. The consumer parses a 20-page PDF with `unpdf` in 87–113 ms CPU.
- **No `proxy.ts`, as decided.** `worker.ts` wraps the OpenNext fetch handler
  instead (`src/server/platform/edge.ts`): it assigns the request id, puts a
  fresh CSP nonce into the request's `Content-Security-Policy` header (Next.js
  reads the nonce from there and applies it to its scripts) and adds the
  security headers to every response. Local `next dev` therefore runs without
  CSP; e2e tests run against the built Worker, where it applies.
- **No Cache Components / PPR**: nonce-based CSP requires request-time
  rendering, so the root layout calls `connection()` and every page renders
  per request (as planned: no ISR in the MVP).
- `wrangler` bundles `worker.ts` with esbuild, which resolves `server-only`
  to its throwing entry; `wrangler.jsonc` aliases it to an empty module
  (`src/worker/server-only.ts`). Next.js keeps enforcing the real guard.
- **OpenNext embeds `.env*` files.** The build copies every value from the
  `.env` files Next.js loads into the Worker bundle (`next-env.mjs`). The
  owner database URLs therefore live in `.env.owner`, and
  `scripts/check-bundle-env.ts` fails the build if anything is embedded.
- **Bundle size.** Output tracing pulled in the Prisma CLI (all engines and
  query compilers, ~30 MB); `outputFileTracingExcludes` removes it. Upload:
  3.9 MiB gzip, startup 191 ms; CI keeps it under 5 MiB.
- Locale routing without middleware: `next/root-params` (stable since
  Next.js 16.3) in `src/i18n/request.ts`; `/` redirects in `src/app/route.ts`.

## Changed — 2026-12-15 (M8): Worker budget 7 MiB gzip

- The Worker upload budget in `scripts/check-worker-size.ts` and CI rises
  from 5 MiB to **7 MiB gzip** (user decision). Measured 6,032 KiB after
  M7: server-side pdf.js through `unpdf` for text extraction (M2) with the
  `pdfjs-dist` wasm traced into the upload, the Prisma query compiler wasm
  and Better Auth with the OAuth plugins. Workers Paid (ADR 0002) allows
  10 MiB gzip; the 5 MiB figure was our own startup-time guard. Details and
  the options that would bring it down again: [`../perf.md`](../perf.md) § M8.

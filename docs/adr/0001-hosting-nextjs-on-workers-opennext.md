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

# 0002 — Workers plan: recommend Workers Paid ($5/month), keep a Free-plan path

- Status: accepted (2026-12-08) — start on Workers Free; moving to Workers Paid ($5/month) is decided by the author after the M0 measurements
- Date: 2026-12-08

## Context

Workers Free allows **10 ms of CPU per invocation** (HTTP, Cron, Workflows
steps; Queue consumers "share the same per invocation CPU limits", so 10 ms on
Free is the safe assumption). Paid costs **$5/month per account** and gives 30 s
default / up to 5 min CPU, 10 M requests and 30 M CPU-ms included
([limits](https://developers.cloudflare.com/workers/platform/limits/),
[pricing](https://developers.cloudflare.com/workers/platform/pricing/)).
Waiting on I/O (fetch, database, model calls) does not count as CPU.

Cloudflare's own limits page says the average Worker uses ~2.2 ms per request,
while SSR or auth typically uses 10–20 ms. Paměť domu has three CPU-heavy
spots:

| Hot spot | Expected CPU | Free-plan problem |
|---|---|---|
| React Server Components render of an app page | ~5–25 ms | intermittent 1102 errors on heavier pages |
| Password hashing at sign-in / sign-up (scrypt in JS) | tens of ms or more | sign-in fails on Free |
| PDF text extraction (`unpdf`) for a 10–50 page document | 50–500 ms | impossible on Free |
| JSON parse of large model responses, verification | 1–20 ms | borderline |

The Cloudflare account is **shared by all three portfolio projects**, so one
Paid subscription covers all of them.

## Considered options

1. **Workers Paid** for the account.
2. **Workers Free** with workarounds for each hot spot.
3. Move CPU-heavy work off Workers (e.g. a container or another cloud).

## Decision (recommended, pending the user)

Option 1, **after measuring**: M0 deploys a skeleton to Free and records CPU
time per route from Workers observability. If any user-facing route or the
consumer exceeds ~7 ms p99, the user is asked to switch the account to Paid.
The design keeps a working Free path so the decision is reversible:

| Hot spot | Paid path | Free path |
|---|---|---|
| SSR | normal | keep server components lean; static landing; client-side rendering for heavy lists |
| Passwords | Better Auth default hashing | custom `password.hash/verify` with WebCrypto PBKDF2 (native) and fewer iterations, *or* switch sign-in to passkeys (one signature verify) — weaker; documented |
| PDF text | `unpdf` in the consumer | AI transcription per page with `claude-haiku-5-5` (≈ $0.001/page), `text_source = ai_transcription` |
| Verification | one step | split per field into separate queue messages |

## Consequences

- Paid: $5/month (≈ CZK 115–125) for the whole account; removes a class of
  intermittent errors that would ruin a live demo; lets the deterministic
  text layer run in code.
- Free: zero cost but a weaker, more expensive-per-document text layer, a
  weaker password hash, and residual risk of 1102 errors during the demo.
- Either way: Queues, Hyperdrive, R2, Workers AI, Rate Limiting and AI Gateway
  have free allowances large enough for the demo (see
  [`../infra/cloudflare.md`](../infra/cloudflare.md)).

## Links

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/queues/platform/limits/
- https://better-auth.com/docs/guides/cloudflare

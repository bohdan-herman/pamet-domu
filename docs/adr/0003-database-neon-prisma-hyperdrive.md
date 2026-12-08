# 0003 — Data: Neon Postgres + Prisma 7 through Hyperdrive; raw SQL where Prisma cannot express it

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

The author decided (2026-12-08): our own backend, database on Neon; Supabase
is not used. The stack uses Postgres + Prisma. The signature feature needs RLS,
pgvector and full-text search inside one transaction.

Facts checked on 2026-12-08:

- **Neon Free**: 1 GB per project, 100 CU-hours per project per month, up to
  2 CU, scale to zero after 5 minutes (cannot be disabled), "Neon doesn't pause
  Free projects for inactivity" — no keep-alive needed; 10 branches; 6 h
  restore window; 5 GB egress; region `aws-eu-central-1` available
  ([plans](https://neon.com/docs/introduction/plans), [regions](https://neon.com/docs/introduction/regions)).
- **pgvector 0.8.7**, `unaccent`, `pg_trgm` available
  ([extensions](https://neon.com/docs/extensions/pg-extensions)).
- **Hyperdrive + Neon**: supported, use Neon's **direct** connection string and
  `pg` ≥ 8.16.3; Neon calls Hyperdrive the recommended approach for Workers
  ([Neon guide](https://neon.com/docs/guides/cloudflare-hyperdrive),
  [Cloudflare guide](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/)).
- **Hyperdrive pools in transaction mode**; `SET` inside a transaction applies
  to that transaction; **query caching is on by default and is not invalidated
  by writes** ([pooling](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/),
  [caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)).
- **Prisma 7.10** is stable; **Prisma 8 is a release candidate** and `npm
  install prisma` now pulls the 8 RC CLI; Better Auth's Prisma adapter does not
  support Prisma 8 yet. Prisma 7 needs the `prisma-client` generator with an
  `output`, a driver adapter, and URLs in `prisma.config.ts`; `runtime =
  "workerd"` exists ([release status](https://www.prisma.io/docs/orm/release-status?view=full),
  [upgrade to 7](https://www.prisma.io/docs/orm/more/upgrade-guides/upgrading-versions/upgrading-to-prisma-7),
  [Workers guide](https://www.prisma.io/docs/guides/v7/deployment/cloudflare-workers)).
- `PrismaNeonHttp` rejects all transactions; `PrismaNeon` (WebSocket) and
  `PrismaPg` support them. OpenNext's DB how-to shows Prisma 7 + `PrismaPg` on
  `env.HYPERDRIVE.connectionString`, a new client per request
  ([OpenNext DB](https://opennext.js.org/cloudflare/howtos/db)).
- Prisma has no native vector type: `Unsupported("halfvec(1024)")?` (optional,
  otherwise create/update are removed for the model) and raw SQL.

## Considered options

1. **Prisma 7 + `@prisma/adapter-pg` over Hyperdrive** (production), Neon
   pooled URL directly from the Worker (preview), Docker Postgres (local).
2. Prisma 7 + `@prisma/adapter-neon` (WebSocket) without Hyperdrive.
3. Drizzle or Kysely instead of Prisma.
4. `@neondatabase/serverless` HTTP driver (`neon()`).
5. Supabase (rejected by the author's decision).

## Decision

Option 1, with these rules:

- **Pin** `prisma@^7` and `@prisma/client@^7` (no Prisma 8 until Better Auth
  supports it).
- **One Prisma client per request** (OpenNext guidance; no module-scope pool —
  Better Auth's Workers guide says the same).
- **Hyperdrive caching disabled** on every config (`--caching-disabled`):
  cached results are keyed by query text, not by `app.ctx`, so a cached read
  could cross users. This is a security decision, not a performance one.
- **All user-facing reads and writes run inside `withUser()`** — an interactive
  `$transaction` that first sets the signed context (ADR 0004). Transactions
  are short; none spans a model call.
- **Raw SQL** (`$queryRaw` tagged templates only — never `$queryRawUnsafe`)
  for hybrid retrieval, vector writes, budget reservation and anything Prisma
  cannot express. Raw SQL lives only in `src/server/dal` and is covered by DB
  tests.
- Postgres **17** on Neon and in Docker (`pgvector/pgvector:pg17`) so local
  and production match.
- Neon compute autoscaling: min 0.25, max 1 CU (protects the 100 CU-hour
  budget during load tests).

## Consequences

- Good: a mainstream TypeScript ORM; typed models; Prisma Migrate history (ADR
  0005); Hyperdrive gives pooled, warm connections near Neon.
- Good: everything is plain Postgres — portable to RDS/Aurora.
- Bad: Prisma interactive transactions over Hyperdrive with `adapter-pg` are
  not documented by either vendor → **M0 spike** with a concurrency test that
  asserts no context bleed between parallel requests.
- Bad: Prisma's vector support is `Unsupported`, so vector code is raw SQL.
- Neutral: Neon scale-to-zero adds a cold start (sub-second) after 5 idle
  minutes; acceptable for a demo; no cron keep-alive is needed.

## Fallback

If interactive transactions misbehave through Hyperdrive: (a) Prisma batch
transactions (`$transaction([setContext, query])`, Prisma's documented RLS
extension pattern) for reads; (b) `pg` directly for RLS-bound reads with
Prisma for typed writes; (c) option 2 (`PrismaNeon` over WebSocket) without
Hyperdrive.

## Links

- https://neon.com/docs/introduction/plans
- https://neon.com/docs/guides/cloudflare-hyperdrive
- https://developers.cloudflare.com/hyperdrive/concepts/query-caching/
- https://www.prisma.io/docs/guides/v7/deployment/cloudflare-workers
- https://opennext.js.org/cloudflare/howtos/db
- https://github.com/prisma/prisma-client-extensions/tree/main/row-level-security

## As built — M0 (2026-12-08): spike result

Versions: Prisma 7.10.1 (`prisma-client` generator, `runtime = "workerd"`),
`@prisma/adapter-pg` 7.10.1, `pg` 8.23.1, Neon Postgres 17.

- **Interactive transactions with `set_config('app.ctx', …, true)` work over
  both paths.** `pnpm check:context-isolation` sent 200 parallel requests for
  two users to the deployed preview: through the **Neon pooler** (4 runs) and
  through a **Hyperdrive** config bound for the spike (5 runs). Every request
  saw only its own context, both as the HMAC-verified user id and as the raw
  setting — 0 mismatches, 0 errors. No fallback (batch transactions, raw
  `pg`, WebSocket adapter) is needed. Locally, the Docker suite repeats this
  with pooled connections reused across transactions and checks that nothing
  is left on a connection after commit or rollback.
- **Negative control:** with Hyperdrive caching switched *on*, the same probe
  still saw no cross-user rows: Hyperdrive did not cache reads inside our
  transactions. The behavioural test alone therefore cannot prove the cache
  is off; the guard is the configuration check `pnpm check:hyperdrive`
  (`caching.disabled === true` for every bound config), which runs before
  every production deploy. Caching stays disabled as decided — reads outside
  a transaction would be exposed.
- Hyperdrive was faster than the pooler from the Worker (health wall time p50
  51 ms vs 105 ms; same CPU). The spike config `pamet-domu-spike` was deleted
  afterwards; preview keeps the Neon pooler as planned.
- **Client per request** (`src/server/db/client.ts`): `PrismaPg` with
  `max: 5` (Workers allow six open sockets per invocation) and `maxUses: 1`,
  so no connection outlives its request.
- Vitest loads the workerd client in Node by compiling the
  `*.wasm?module` import itself (`vitest.config.ts`); there is one generated
  client for the Worker, `next dev` and tests.
- The draft models moved to `db/schema.draft.prisma`; `prisma/schema.prisma`
  holds only the generator and datasource until M1 migrates the tables.
- `pnpm audit` found GHSA-7589-6fvf-x4pw in `effect` pulled by the Prisma CLI
  (`@prisma/config` pins 3.20.0); a pnpm override to 3.22.6 fixes it until
  Prisma updates the pin.

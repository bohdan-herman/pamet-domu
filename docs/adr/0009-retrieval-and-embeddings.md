# 0009 — Retrieval: hybrid FTS + pgvector inside Postgres (under RLS), `bge-m3` embeddings from Workers AI

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

Owners ask short Czech questions ("můžu mít psa?", "kdo platí okna?") against
legal-style Czech text. Czech is highly inflected and Postgres has no Czech
stemmer. The permission guarantee (ADR 0004) requires that ranking happens on
rows the asker may see, inside the database.

Facts checked on 2026-12-08: pgvector 0.8.7 on Neon, HNSW ≤ 2,000 dims;
`unaccent` and `pg_trgm` available; no Czech dictionary
([Neon extensions](https://neon.com/docs/extensions/pg-extensions)).
Workers AI `@cf/baai/bge-m3` is multilingual (100+ languages), 1,024-dim dense
vectors, $0.0118 per M tokens, inside the free 10,000 neurons/day (≈ 9 M
tokens/day) ([model](https://developers.cloudflare.com/workers-ai/models/bge-m3/),
[pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/),
[model card](https://huggingface.co/BAAI/bge-m3)). Anthropic does not offer an
embeddings endpoint.

## Considered options

1. **Postgres hybrid**: FTS (`simple` + `unaccent`) + pgvector exact KNN,
   reciprocal rank fusion, all in one SQL statement under RLS.
2. Cloudflare **Vectorize** with metadata filters for building/visibility.
3. Voyage AI embeddings (another account and key).
4. FTS only.

## Decision

Option 1 with `bge-m3` via the Workers AI binding.

- `chunks.embedding halfvec(1024)` (half the storage of `vector`; cosine
  supported) — written by raw SQL.
- `chunks.tsv tsvector` generated from `heading || text` with text search
  configuration `public.cs_simple` (copy of `simple`, `unaccent` mapping).
- **Chunking**: structure-aware — bylaws by article (`Čl.` / `§`), minutes by
  resolution and agenda item, contracts by clause, otherwise by paragraph;
  300–800 tokens, never crossing a document; each chunk keeps pages and
  offsets.
- **Query**: one CTE: top 40 by cosine distance within `building_id`, top 40
  by `ts_rank_cd`, RRF with k = 60, superseded chunks × 0.5, top 8. RLS
  applies to `chunks` in every branch automatically.
- **No HNSW in the MVP**: per-building corpora are small; exact search is
  correct under RLS filtering (approximate indexes can return too few rows
  after filtering). Add HNSW + `hnsw.iterative_scan` when a building passes
  ~50 K chunks.
- **Relevance floor** calibrated on the eval set (no model call below it).
- Tests use a deterministic fake embedder; the retrieval eval runs against
  real `bge-m3` (recall@8 and MRR vs an FTS-only baseline).

## Consequences

- Good: permissions are enforced where ranking happens; one database; plain
  SQL that runs on RDS/Aurora too.
- Good: embeddings are free at demo scale and need no extra account.
- Bad: Workers AI embeddings tie ingestion to Cloudflare (adapter isolates it;
  re-embedding on AWS is a one-off job).
- Bad: exact scans grow linearly with a building's chunk count (fine for
  buildings; documented threshold).
- Vectorize rejected because the permission filter would be application
  code, which is exactly what this project argues against.

## As built (M2, written 2026-12-09, unverified until M8)

Chunker `src/server/ingest/chunker.ts` (articles, §, resolutions, agenda
items and numbered clauses start sections; 300–800 tokens estimated as
characters / 4; long paragraphs split at sentence ends; page and offsets
kept). Embeddings `@cf/baai/bge-m3` in batches of 32, validated to 1024
dimensions, stored as `halfvec(1024)` with one `unnest` insert per document;
locally and in tests a deterministic hashed bag-of-words fake
(`EMBEDDINGS=fake`). Retrieval itself is M3.

## As built (M3, written 2026-12-14, unverified until M8)

`src/server/dal/retrieval.ts`: the query as decided (40 + 40, RRF k = 60,
superseded × 0.5, top 8), one tagged statement inside `withUser`. The
question goes to FTS folded (lowercase, no diacritics), without stopwords
and with prefix matching (`ftsQuery`), because Czech inflection defeats
exact `simple` tokens. Relevance floor: a passage stays if it has an FTS
hit or a cosine similarity ≥ `RETRIEVAL_MIN_SIMILARITY` (default 0.5, a
placeholder until the retrieval eval runs on real `bge-m3` vectors,
`docs/evals.md`). Tests: `tests/db/retrieval.test.ts` (roles,
`EXPLAIN ANALYZE` at 5,000 chunks), `tests/db/retrieval-property.test.ts`
(T11), `tests/evals/retrieval.eval.ts`.

## Links

- https://github.com/pgvector/pgvector
- https://neon.com/docs/extensions/pgvector
- https://neon.com/docs/extensions/unaccent
- https://developers.cloudflare.com/workers-ai/models/bge-m3/

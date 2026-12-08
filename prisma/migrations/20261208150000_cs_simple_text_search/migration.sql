-- Full-text search configuration for Czech documents (ADR 0009). Postgres
-- ships no Czech stemmer: `simple` plus `unaccent` so "usnesení" matches
-- "usneseni"; the embeddings handle morphology. Used by chunks.tsv from M2.
create text search configuration public.cs_simple (copy = pg_catalog.simple);
alter text search configuration public.cs_simple
  alter mapping for hword, hword_part, word with public.unaccent, pg_catalog.simple;

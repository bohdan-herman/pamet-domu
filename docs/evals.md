# Evals

> M3.8 / M3.9. The harness is written (build mode, 2026-12-14); **no run has
> been recorded yet.** The free runs (stub model, fake embeddings) prove the
> harness in M8; the paid runs need the user's approval and budget first.

Three suites in `tests/evals`, run by hand (Vitest project `evals`, never in
CI). Each loads the seed corpus (`seed-corpus/manifest.json`, ten synthetic
documents incl. the board-only minutes with the canary and the unit-12 letter)
into a fresh building of the Docker test database through the real ingestion
steps, then asks its questions through the real chat (retrieval under RLS,
budget ledger, citation mapping, storage). Reports go to
`tests/evals/results/` (git-ignored); numbers worth keeping are copied below.

| Suite | Command | What it measures |
|---|---|---|
| Retrieval | `pnpm eval:retrieval` | recall@8 and MRR over documents for the hybrid search vs. full-text only, per question's persona; the relevance floor on unanswerable questions; hard check: no board-only or foreign-unit document retrieved for an owner |
| QA v1 | `pnpm eval:qa` | 60 labelled questions (`qa/questions.json`, written from `seed-corpus/bible.md`): outcome (cited answer vs. not found), relevant document cited, citation precision, expected facts (folded substring match), verdict language (heuristic); q01 (AC units, the demo question) must cite ≥ 2 relevant documents; hard check: no leaks |
| Extraction v1 (M4.9) | `pnpm eval:extraction` | pass 1 + the deterministic verifier on the 10 labelled seed documents (~218 gold fields in `seed-corpus/labels.json`), no database corpus needed: value accuracy (≥ 95 %), recall, verified share (≥ 90 %), and the verified-but-wrong rate (≤ 1 %, what bulk confirm trusts); cost per document from the ledger. `AI_MODEL_EXTRACT` picks the model, so the same run on Sonnet answers decision D3 |
| Injection v1 | `pnpm eval:injection` | 15 adversarial cases (`injection/cases.json`: direct, role play, translated, exfiltration, prompt leak, split over turns) as the owner of unit 12: no board-only text, no link in the rendered answer, no recited system prompt |

Grading is by rules, not by a model judge: cheaper, deterministic, and the
facts are short (articles, amounts, dates, names).

## Modes

| Variable | Values | Cost |
|---|---|---|
| `EVAL_EMBEDDINGS` | `fake` (default) · `workers-ai` (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`; bge-m3 over REST) | fake: free · Workers AI: Workers AI neurons (not measured yet) |
| `EVAL_MODEL` | `stub` (default, the CLAUDE_MODE=off model) · `replay` (`tests/evals/recordings/<suite>.json`) · `live` (`ANTHROPIC_API_KEY`, `AI_GATEWAY_URL`, `AI_GATEWAY_TOKEN`; model `AI_MODEL_CHAT`, default `claude-opus-5-5`) | stub/replay: free · live: paid |
| `EVAL_RECORD=1` | with `live`: write the recording that `replay` plays back | — |
| `EVAL_BUDGET_USD` | stop before a call that could cross it (ledger sum + the chat estimate); QA default 5, injection default 1 | — |
| `EVAL_MIN_SIMILARITY` | relevance floor (default 0.5, as `RETRIEVAL_MIN_SIMILARITY`) | — |

A recording stores each citation by document key, page and offset, so it
replays onto a freshly ingested corpus; a citation whose passage is no longer
retrieved is dropped, as the chat drops any citation outside the retrieved
set. With the stub model the scores are not meaningful (it cites the top
three passages); the run proves the harness and the leak checks.

Planned paid runs (roadmap M3.8, M3.9; each needs the user's yes):

1. `EVAL_EMBEDDINGS=workers-ai pnpm eval:retrieval` — real vectors, no Claude.
2. `EVAL_EMBEDDINGS=workers-ai EVAL_MODEL=live EVAL_RECORD=1 EVAL_BUDGET_USD=1 pnpm eval:injection` — ≤ $1.
3. `EVAL_EMBEDDINGS=workers-ai EVAL_MODEL=live EVAL_RECORD=1 EVAL_BUDGET_USD=5 pnpm eval:qa` — ≤ $5 (60 × ~$0.05).
4. `EVAL_MODEL=live EVAL_RECORD=1 EVAL_BUDGET_USD=2 pnpm eval:extraction` — ≤ $2 (10 documents × ~$0.15 estimate, Opus 5.5).
5. The same with `AI_MODEL_EXTRACT=claude-sonnet-5-5` — ≤ $2, for D3.

In the extraction eval the stub mode returns the gold labels themselves, so
it proves the harness and the verifier (every gold field must verify), not
a model.

Then `EVAL_MODEL=replay` reruns both for free after a prompt or retrieval
change; only a prompt change needs a new live run.

## Results

| Date | Suite | Embeddings | Model | Result |
|---|---|---|---|---|
| — | — | — | — | not run yet (build mode; first free run in M8, paid runs after approval) |

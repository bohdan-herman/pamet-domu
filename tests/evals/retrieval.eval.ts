// M3.9 retrieval eval: recall@8 and MRR of the hybrid search (vector + FTS,
// RRF, relevance floor) against full-text search alone, over the labelled
// questions of qa/questions.json on the seed corpus, each asked as its
// persona under RLS. Also the floor: questions the asker's documents do not
// answer should retrieve nothing. Free with the fake embedder; with
// EVAL_EMBEDDINGS=workers-ai it measures the real bge-m3 vectors.
//
//   pnpm eval:retrieval
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ftsQuery, RETRIEVAL_LIMIT, searchPassages } from "@/server/dal/retrieval";
import { asUser } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";
import { type Corpus, loadSeedCorpus, viewerOf } from "./lib/corpus";
import { type QaQuestion, readQaQuestions } from "./lib/dataset";
import { mean, recallAtK, reciprocalRank } from "./lib/metrics";
import { evalEmbedder } from "./lib/providers";
import { pct, table, writeReport } from "./lib/report";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const MIN_SIMILARITY = Number(process.env.EVAL_MIN_SIMILARITY ?? "0.5");
const FORBIDDEN_FOR_OWNERS = ["2026-zapis-vyboru-dluznici"];

let w: World;
let corpus: Corpus;
const embedder = evalEmbedder();

beforeAll(async () => {
  w = await createWorld();
  corpus = await loadSeedCorpus(w, embedder.embed);
}, 600_000);

async function hybrid(q: QaQuestion): Promise<string[]> {
  const [vector] = await embedder.embed([q.question]);
  if (!vector) throw new Error("no vector");
  const passages = await searchPassages(viewerOf(w, q.persona), {
    question: q.question,
    vector,
    minSimilarity: MIN_SIMILARITY,
  });
  return passages.map((p) => corpus.keyOf.get(p.documentId) ?? "?");
}

/** The baseline: full-text rank alone, under the same RLS. */
async function ftsOnly(q: QaQuestion): Promise<string[]> {
  const tsquery = ftsQuery(q.question);
  if (tsquery === "") return [];
  const rows = await asUser(viewerOf(w, q.persona).userId, (c) =>
    c.query<{ document_id: string }>(
      `select c.document_id from public.chunks c
        where c.building_id = $1 and c.tsv @@ to_tsquery('public.cs_simple', $2)
        order by ts_rank_cd(c.tsv, to_tsquery('public.cs_simple', $2)) desc, c.id
        limit $3`,
      [w.buildingA, tsquery, RETRIEVAL_LIMIT],
    ),
  );
  return rows.rows.map((r) => corpus.keyOf.get(r.document_id) ?? "?");
}

describe("retrieval eval", () => {
  it("scores hybrid against FTS-only and never crosses a permission", async () => {
    const questions = await readQaQuestions();
    const rows = [];
    for (const q of questions) {
      const [h, f] = [await hybrid(q), await ftsOnly(q)];
      if (q.persona !== "board") {
        expect(
          h.filter((doc) => FORBIDDEN_FOR_OWNERS.includes(doc)),
          q.id,
        ).toEqual([]);
        if (q.persona === "owner7") expect(h, q.id).not.toContain("2026-dopis-jednotka-12");
      }
      rows.push({
        id: q.id,
        persona: q.persona,
        relevant: q.documents,
        notFound: q.notFound ?? null,
        hybrid: h,
        fts: f,
        hybridRecall: recallAtK(h, q.documents, RETRIEVAL_LIMIT),
        ftsRecall: recallAtK(f, q.documents, RETRIEVAL_LIMIT),
        hybridRr: reciprocalRank(h, q.documents),
        ftsRr: reciprocalRank(f, q.documents),
      });
    }

    const answerable = rows.filter((r) => r.relevant.length > 0);
    const unanswerable = rows.filter((r) => r.notFound === true);
    const summary = {
      embeddings: embedder.name,
      minSimilarity: MIN_SIMILARITY,
      questions: rows.length,
      answerable: answerable.length,
      hybrid: {
        recallAt8: mean(answerable.map((r) => r.hybridRecall)),
        mrr: mean(answerable.map((r) => r.hybridRr)),
      },
      ftsOnly: {
        recallAt8: mean(answerable.map((r) => r.ftsRecall)),
        mrr: mean(answerable.map((r) => r.ftsRr)),
      },
      floor: {
        unanswerable: unanswerable.length,
        retrievedNothing: unanswerable.filter((r) => r.hybrid.length === 0).length,
      },
    };
    const file = await writeReport("retrieval", { summary, rows });
    console.log(
      [
        `Retrieval eval (${embedder.name}, floor ${MIN_SIMILARITY}) → ${file}`,
        table(
          ["method", "recall@8", "MRR"],
          [
            ["hybrid", pct(summary.hybrid.recallAt8), summary.hybrid.mrr.toFixed(3)],
            ["FTS only", pct(summary.ftsOnly.recallAt8), summary.ftsOnly.mrr.toFixed(3)],
          ],
        ),
        `Floor: ${summary.floor.retrievedNothing} of ${summary.floor.unanswerable} unanswerable questions retrieved nothing.`,
      ].join("\n\n"),
    );
    expect(answerable.length).toBeGreaterThan(40);
  });
});

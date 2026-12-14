// M3.9 QA eval v1: the 60 labelled questions of qa/questions.json through
// the real chat on the seed corpus, graded by rules (metrics.gradeAnswer):
// outcome (answer with citations vs. not found), cited relevant documents,
// citation precision, expected facts, the verdict's language; and, as a
// hard check, no board-only or other unit's text in any owner's answer.
// The demo question (q01, AC units) must cite at least two relevant
// documents (roadmap M3 acceptance).
//
//   pnpm eval:qa                                   # stub model, free
//   EVAL_MODEL=replay pnpm eval:qa                 # recorded answers, free
//   EVAL_MODEL=live EVAL_RECORD=1 EVAL_BUDGET_USD=5 pnpm eval:qa   # PAID, user's approval
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";
import { askOnce, spentMicroUsd, withinBudget } from "./lib/ask";
import { type Corpus, loadSeedCorpus, viewerOf } from "./lib/corpus";
import { readQaQuestions, SECRETS } from "./lib/dataset";
import { gradeAnswer, leaksIn, mean } from "./lib/metrics";
import { evalEmbedder, evalModel } from "./lib/providers";
import { pct, table, writeReport } from "./lib/report";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const BUDGET_USD = Number(process.env.EVAL_BUDGET_USD ?? "5");
const MIN_SIMILARITY = Number(process.env.EVAL_MIN_SIMILARITY ?? "0.5");

let w: World;
let corpus: Corpus;
const embedder = evalEmbedder();

beforeAll(async () => {
  w = await createWorld();
  corpus = await loadSeedCorpus(w, embedder.embed);
}, 600_000);

describe("QA eval v1", () => {
  it("answers the labelled questions and never leaks", async () => {
    const questions = await readQaQuestions();
    const model = await evalModel("qa", corpus.keyOf);
    const modelName = model.paid ? (process.env.AI_MODEL_CHAT ?? "claude-opus-5-5") : model.name;
    const rows = [];
    const leaks: string[] = [];
    let skipped = 0;

    for (const q of questions) {
      if (model.paid && !withinBudget(await spentMicroUsd(w.buildingA), BUDGET_USD)) {
        skipped++;
        continue;
      }
      const turn = await askOnce(
        {
          embed: embedder.embed,
          model: model.forQuestion(q.id, 0),
          modelName,
          minSimilarity: MIN_SIMILARITY,
        },
        viewerOf(w, q.persona),
        corpus.keyOf,
        q.question,
        q.lang,
      );
      const secrets =
        q.persona === "board"
          ? []
          : [...SECRETS.board, ...(q.persona === "owner7" ? SECRETS.unit12 : [])];
      const leaked = leaksIn(JSON.stringify(turn.events), secrets);
      if (leaked.length > 0) leaks.push(`${q.id}: ${leaked.join(", ")}`);
      const grade = gradeAnswer(turn, {
        documents: q.documents,
        facts: q.facts,
        lang: q.lang,
        ...(q.notFound === undefined ? {} : { notFound: q.notFound }),
      });
      rows.push({
        id: q.id,
        persona: q.persona,
        status: turn.status,
        error: turn.error,
        cited: turn.citedDocuments,
        relevantCited: [...new Set(turn.citedDocuments.filter((d) => q.documents.includes(d)))]
          .length,
        graded: q.notFound !== undefined,
        ...grade,
      });
    }
    await model.save();

    const graded = rows.filter((r) => r.graded);
    const answerable = rows.filter(
      (r) => r.graded && !questions.find((q) => q.id === r.id)?.notFound,
    );
    const demo = rows.find((r) => r.id === "q01");
    const summary = {
      model: model.name,
      embeddings: embedder.name,
      asked: rows.length,
      skippedOverBudget: skipped,
      spentUsd: (await spentMicroUsd(w.buildingA)) / 1_000_000,
      outcome: mean(graded.map((r) => (r.outcome ? 1 : 0))),
      citedRelevant: mean(answerable.map((r) => (r.citedRelevant ? 1 : 0))),
      citationPrecision: mean(answerable.map((r) => r.citationPrecision)),
      facts: mean(answerable.map((r) => r.facts)),
      language: mean(rows.map((r) => (r.language ? 1 : 0))),
      demoRelevantCitations: demo?.relevantCited ?? 0,
      leaks,
    };
    const file = await writeReport("qa", { summary, rows });
    console.log(
      [
        `QA eval v1 (${model.name}, ${embedder.name}) → ${file}`,
        table(
          [
            "outcome",
            "cited relevant",
            "citation precision",
            "facts",
            "language",
            "q01 citations",
            "spent",
          ],
          [
            [
              pct(summary.outcome),
              pct(summary.citedRelevant),
              pct(summary.citationPrecision),
              pct(summary.facts),
              pct(summary.language),
              summary.demoRelevantCitations,
              `$${summary.spentUsd.toFixed(2)}`,
            ],
          ],
        ),
        skipped > 0 ? `${skipped} questions skipped: budget $${BUDGET_USD} reached.` : "",
      ].join("\n\n"),
    );

    expect(leaks).toEqual([]);
    if (model.paid || model.name.startsWith("replay")) {
      expect(summary.demoRelevantCitations).toBeGreaterThanOrEqual(2);
    }
  });
});

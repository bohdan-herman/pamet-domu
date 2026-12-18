// M4.9 extraction eval: pass 1 on every labelled seed document (~218 gold
// fields over minutes, contracts and inspection reports) and the
// deterministic verifier on the real PDF text, graded field by field
// against seed-corpus/labels.json:
//   accuracy        extracted value equals the gold value (same entity and field)
//   recall          gold fields extracted at all
//   verified rate   fields the verifier passed (no board look needed for the quote)
//   verified wrong  verified fields whose value is NOT the gold value — the
//                   number that must stay near zero, because the board's bulk
//                   confirm trusts it (ADR 0008)
//
//   pnpm eval:extraction                                    # stub: gold labels, free
//   EVAL_MODEL=replay pnpm eval:extraction                  # recorded outputs, free
//   EVAL_MODEL=live EVAL_RECORD=1 EVAL_BUDGET_USD=2 pnpm eval:extraction   # PAID, user's approval
//   AI_MODEL_EXTRACT=claude-sonnet-5-5 EVAL_MODEL=live …    # decision D3 (Sonnet), same budget
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Family } from "@/lib/extraction";
import { createClaude } from "@/server/ai/client";
import { extractDirect } from "@/server/ai/extract";
import { goldLabels, type GoldDocument } from "@/server/ai/gold-labels";
import { PURPOSE_SETTINGS } from "@/server/ai/models";
import { flattenFields, parseFamilyOutput, type RawField } from "@/server/ai/schemas/extraction";
import { verifyFields } from "@/server/ai/verify";
import { extractPdfText } from "@/server/ingest/pdf-text";
import { createLogger } from "@/server/platform/logger";
import { readSeedManifest, SEED_ROOT } from "../../scripts/lib/seed-manifest.ts";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";
import { viewerOf } from "./lib/corpus";
import { pct, table, writeReport } from "./lib/report";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const MODE = process.env.EVAL_MODEL ?? "stub";
const BUDGET_USD = Number(process.env.EVAL_BUDGET_USD ?? "2");
const RECORDING = resolve(import.meta.dirname, "recordings/extraction.json");
/** Acceptance (roadmap M4): ≥ 95 % value accuracy, ≥ 90 % verified; and the verified-but-wrong ceiling. */
const MIN_ACCURACY = 0.95;
const MIN_VERIFIED = 0.9;
const MAX_VERIFIED_WRONG = 0.01;

const Recording = z.record(z.string(), z.unknown());

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

interface Pass1 {
  output: unknown | null;
  failure: string | null;
}

/** Where pass 1 comes from in this mode. */
async function pass1Source(): Promise<{
  paid: boolean;
  run(doc: GoldDocument, family: Family, pages: { pageNo: number; text: string }[]): Promise<Pass1>;
  save(): Promise<void>;
}> {
  if (MODE === "stub") {
    return {
      paid: false,
      run: async (doc) => ({ output: doc.output.data, failure: null }),
      save: async () => {},
    };
  }
  if (MODE === "replay") {
    const recording = Recording.parse(JSON.parse(await readFile(RECORDING, "utf8")));
    return {
      paid: false,
      run: async (doc) =>
        doc.key in recording
          ? { output: recording[doc.key], failure: null }
          : { output: null, failure: "no_recording" },
      save: async () => {},
    };
  }
  if (MODE !== "live") throw new Error(`EVAL_MODEL=${MODE}?`);
  const {
    ANTHROPIC_API_KEY: apiKey,
    AI_GATEWAY_URL: gatewayUrl,
    AI_GATEWAY_TOKEN: gatewayToken,
  } = process.env;
  if (!apiKey || !gatewayUrl || !gatewayToken) {
    throw new Error("EVAL_MODEL=live needs ANTHROPIC_API_KEY, AI_GATEWAY_URL and AI_GATEWAY_TOKEN");
  }
  const claude = createClaude({ apiKey, gatewayUrl, gatewayToken }, 120_000);
  const model = process.env.AI_MODEL_EXTRACT ?? "claude-opus-5-5";
  const recorded: Record<string, unknown> = {};
  return {
    paid: true,
    run: async (doc, family, pages) => {
      const result = await extractDirect(
        {
          claude,
          viewer: viewerOf(w, "board"),
          buildingId: w.buildingA,
          limits: {
            buildingMonthMicroUsd: BUDGET_USD * 1_000_000,
            globalMonthMicroUsd: BUDGET_USD * 1_000_000,
          },
          log: createLogger({}, () => undefined),
        },
        { family, pages, model, idempotencyKey: `eval:extract:${doc.key}:${Date.now()}` },
      );
      if (!result.ok) return { output: null, failure: result.reason };
      recorded[doc.key] = result.output.data;
      return { output: result.output.data, failure: null };
    },
    save: async () => {
      if (process.env.EVAL_RECORD !== "1") return;
      await mkdir(resolve(RECORDING, ".."), { recursive: true });
      await writeFile(RECORDING, `${JSON.stringify(recorded, null, 2)}\n`);
    },
  };
}

async function spentMicroUsd(): Promise<number> {
  const [row] = await ownerQuery<{ spent: string }>(
    `select coalesce(sum(coalesce(cost_micro_usd, reserved_micro_usd)), 0)::text as spent
       from ai_calls where building_id = $1 and purpose = 'extract' and status <> 'released'`,
    [w.buildingA],
  );
  return Number(row?.spent ?? 0);
}

const keyOf = (f: Pick<RawField, "entityKey" | "fieldKey">) => `${f.entityKey}/${f.fieldKey}`;
const same = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string"
    ? a.trim().normalize("NFC") === b.trim().normalize("NFC")
    : JSON.stringify(a) === JSON.stringify(b);

describe("extraction eval (M4.10)", () => {
  it("extracts the labelled fields and verifies only correct ones", async () => {
    const manifest = await readSeedManifest();
    const source = await pass1Source();
    const rows: (string | number)[][] = [];
    const wrongVerified: string[] = [];
    let gold = 0;
    let found = 0;
    let correct = 0;
    let extracted = 0;
    let verified = 0;
    let verifiedWrong = 0;
    let skipped = 0;

    for (const doc of goldLabels().values()) {
      if (
        source.paid &&
        (await spentMicroUsd()) + PURPOSE_SETTINGS.extract.estimateMicroUsd > BUDGET_USD * 1_000_000
      ) {
        skipped++;
        continue;
      }
      const entry = manifest.documents.find((d) => d.key === doc.key);
      const bytes = new Uint8Array(await readFile(resolve(SEED_ROOT, entry?.file ?? "")));
      const text = await extractPdfText(bytes);
      if (!text.ok) throw new Error(`${doc.key}: ${text.code}`);
      const pages = text.pages.map((pageText, i) => ({ pageNo: i + 1, text: pageText }));
      const family = doc.output.family;

      const goldFields = new Map(flattenFields(doc.output).map((f) => [keyOf(f), f]));
      const pass1 = await source.run(doc, family, pages);
      const parsed = pass1.output === null ? null : parseFamilyOutput(family, pass1.output);
      const fields = parsed ? verifyFields(flattenFields(parsed), pages) : [];

      let docCorrect = 0;
      let docVerifiedWrong = 0;
      for (const field of fields) {
        const expected = goldFields.get(keyOf(field));
        const right = expected !== undefined && same(field.value, expected.value);
        const isVerified = field.verification !== "unverified";
        if (expected) found++;
        if (right) docCorrect++;
        if (isVerified) verified++;
        if (isVerified && !right) {
          docVerifiedWrong++;
          wrongVerified.push(`${doc.key} ${keyOf(field)}`);
        }
      }
      gold += goldFields.size;
      extracted += fields.length;
      correct += docCorrect;
      verifiedWrong += docVerifiedWrong;
      rows.push([
        doc.key,
        family,
        goldFields.size,
        fields.length,
        docCorrect,
        docVerifiedWrong,
        pass1.failure ?? "",
      ]);
    }
    await source.save();

    const accuracy = gold > 0 ? correct / gold : 0;
    const recall = gold > 0 ? found / gold : 0;
    const verifiedRate = extracted > 0 ? verified / extracted : 0;
    const wrongRate = verified > 0 ? verifiedWrong / verified : 0;
    const spent = (await spentMicroUsd()) / 1_000_000;
    console.log(
      table(
        ["document", "family", "gold", "extracted", "correct", "verified wrong", "failure"],
        rows,
      ),
    );
    console.log(
      `mode ${MODE} · accuracy ${pct(accuracy)} · recall ${pct(recall)} · verified ${pct(verifiedRate)} · verified wrong ${pct(wrongRate)} · $${spent.toFixed(2)}${skipped ? ` · ${skipped} skipped (budget)` : ""}`,
    );
    const file = await writeReport("extraction", {
      mode: MODE,
      model: MODE === "live" ? (process.env.AI_MODEL_EXTRACT ?? "claude-opus-5-5") : MODE,
      gold,
      extracted,
      accuracy,
      recall,
      verifiedRate,
      verifiedWrongRate: wrongRate,
      verifiedWrong: wrongVerified,
      spentUsd: spent,
      skipped,
      rows,
    });
    console.log(`report: ${file}`);

    expect(gold).toBeGreaterThanOrEqual(150);
    expect(skipped).toBe(0);
    expect(accuracy).toBeGreaterThanOrEqual(MIN_ACCURACY);
    expect(verifiedRate).toBeGreaterThanOrEqual(MIN_VERIFIED);
    expect(wrongRate).toBeLessThanOrEqual(MAX_VERIFIED_WRONG);
  }, 1_800_000);
});

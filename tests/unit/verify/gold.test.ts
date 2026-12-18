// The verifier against the hand-labelled seed corpus (M4.3, M4.10): every
// gold field — a correct value with a verbatim quote — must verify on the
// real PDF text layer. A failure here is a verifier bug (or a label that no
// longer matches its PDF), never a model error.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { goldLabels } from "@/server/ai/gold-labels";
import { flattenFields } from "@/server/ai/schemas/extraction";
import { verifyFields } from "@/server/ai/verify";
import { extractPdfText } from "@/server/ingest/pdf-text";
import { sha256BytesHex } from "@/server/platform/crypto";
import { readSeedManifest, SEED_ROOT } from "../../../scripts/lib/seed-manifest.ts";

const manifest = await readSeedManifest();
const gold = [...goldLabels().values()];

describe("gold labels of the seed corpus", () => {
  it("label ~150 or more fields across minutes, contracts and inspection reports", () => {
    const fields = gold.flatMap((doc) => flattenFields(doc.output));
    expect(fields.length).toBeGreaterThanOrEqual(150);
    expect(new Set(gold.map((doc) => doc.output.family))).toEqual(
      new Set(["minutes", "contract", "inspection"]),
    );
  });

  it.each(gold.map((doc) => [doc.key, doc] as const))(
    "%s verifies field by field",
    async (key, doc) => {
      const entry = manifest.documents.find((d) => d.key === key);
      expect(entry, `${key} is in the manifest`).toBeDefined();
      const bytes = new Uint8Array(await readFile(resolve(SEED_ROOT, entry?.file ?? "")));
      expect(await sha256BytesHex(bytes)).toBe(doc.sha256);

      const text = await extractPdfText(bytes);
      if (!text.ok) throw new Error(`${key}: ${text.code}`);
      const pages = text.pages.map((pageText, i) => ({ pageNo: i + 1, text: pageText }));
      const verified = verifyFields(flattenFields(doc.output), pages);
      const failures = verified
        .filter((field) => field.verification === "unverified")
        .map((field) => `${field.entityKey} ${field.fieldKey}: ${field.detail}`);
      expect(failures).toEqual([]);
    },
  );

  it.each(manifest.documents.map((d) => [d.key, d.file] as const))(
    "%s reaches ingestion without its watermark or page footer (design review M8, B-4)",
    async (_key, file) => {
      const text = await extractPdfText(new Uint8Array(await readFile(resolve(SEED_ROOT, file))));
      if (!text.ok) throw new Error(`${file}: ${text.code}`);
      for (const page of text.pages) {
        expect(page).not.toContain("SYNTETICKÝ DOKUMENT");
        expect(page).not.toMatch(/· \d+ \/ \d+\s*$/);
        expect(page.trim()).not.toBe("");
      }
    },
  );
});

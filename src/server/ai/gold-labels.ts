import "server-only";
import { z } from "zod";
import { FAMILIES } from "@/lib/extraction";
import labels from "../../../seed-corpus/labels.json";
import { parseFamilyOutput, type FamilyOutput } from "./schemas/extraction";

/**
 * The hand-written gold labels of the seed corpus (M4.10,
 * seed-corpus/labels.json): the extraction eval's ground truth, and the
 * extraction a building gets when Claude is off (CLAUDE_MODE=off, local
 * development and the e2e suite). Keyed by the PDF's SHA-256, so only the
 * exact seed files match; any other upload is extracted by nothing.
 */
const LabelsFile = z.object({
  version: z.literal(1),
  documents: z.record(
    z.string(),
    z.object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      family: z.enum(FAMILIES),
      extraction: z.unknown(),
    }),
  ),
});

export interface GoldDocument {
  key: string;
  sha256: string;
  output: FamilyOutput;
}

let cache: Map<string, GoldDocument> | null = null;

/** Parsed once per isolate; a label that does not match its schema is a build error in tests. */
export function goldLabels(): Map<string, GoldDocument> {
  if (cache) return cache;
  const file = LabelsFile.parse(labels);
  const bySha = new Map<string, GoldDocument>();
  for (const [key, entry] of Object.entries(file.documents)) {
    const output = parseFamilyOutput(entry.family, entry.extraction);
    if (!output) throw new Error(`seed-corpus/labels.json: ${key} does not match its schema`);
    bySha.set(entry.sha256, { key, sha256: entry.sha256, output });
  }
  cache = bySha;
  return bySha;
}

export const goldForFile = (sha256: string): GoldDocument | null =>
  goldLabels().get(sha256) ?? null;

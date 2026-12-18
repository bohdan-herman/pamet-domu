import "server-only";
import { z } from "zod";

/** bge-m3 dense vectors (ADR 0009). */
export const EMBEDDING_DIMENSIONS = 1024;
export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
const BATCH = 32;

export type Embedder = (texts: string[]) => Promise<number[][]>;

const BgeM3Output = z.object({
  data: z.array(z.array(z.number()).length(EMBEDDING_DIMENSIONS)),
});

/** Workers AI bge-m3, in batches; the output is validated before it reaches SQL. */
export function workersAiEmbedder(ai: Ai): Embedder {
  return async (texts) => {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const batch = texts.slice(i, i + BATCH);
      const output = BgeM3Output.parse(await ai.run(EMBEDDING_MODEL, { text: batch }));
      if (output.data.length !== batch.length) throw new Error("Embedding count mismatch");
      vectors.push(...output.data);
    }
    return vectors;
  };
}

/** FNV-1a, 32 bit: a stable hash for the fake embedder. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic fake (local, tests, CI): a hashed bag of normalised words,
 * L2-normalised, so texts sharing words are close in cosine distance and
 * the same text always gives the same vector. No network, no cost.
 */
export function fakeEmbed(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const words =
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const word of words) {
    const hash = fnv1a(word);
    const index = hash % EMBEDDING_DIMENSIONS;
    vector[index] = (vector[index] ?? 0) + (hash & 0x80000000 ? -1 : 1);
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
}

export const fakeEmbedder: Embedder = async (texts) => texts.map(fakeEmbed);

/** pgvector text form for a `::halfvec(1024)` cast. */
export const toVectorLiteral = (vector: number[]): string =>
  `[${vector.map((value) => (Number.isFinite(value) ? value.toFixed(6) : "0")).join(",")}]`;

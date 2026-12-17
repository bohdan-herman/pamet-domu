// The seed corpus manifest (M2.9): what each seed document is, where its
// source and PDF live, and how it is filed in the demo building.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { DOC_TYPES, VISIBILITIES } from "../../src/lib/documents.ts";

export const SeedDocument = z
  .object({
    key: z.string().regex(/^[a-z0-9-]+$/),
    source: z.string().regex(/^source\/[a-z0-9-]+\.html$/),
    file: z.string().regex(/^pdf\/[a-z0-9-]+\.pdf$/),
    title: z.string().min(1).max(200),
    docType: z.enum(DOC_TYPES),
    documentDate: z.iso.date().nullable(),
    visibility: z.enum(VISIBILITIES),
    unitLabel: z.string().min(1).max(20).nullable(),
    published: z.boolean(),
    provenance: z.enum(["synthetic", "official"]),
    sourceNote: z.string().max(300).nullable(),
    /** false: not filed by `pnpm db:seed` (the demo and e2e upload it by hand, M4). */
    seeded: z.boolean().optional(),
    /**
     * Filed in the demo template but left in review, so every copy's board
     * has one document in "Ke kontrole" for the demo script's 1:10 step
     * (design review M-11).
     */
    demoReview: z.boolean().optional(),
  })
  .refine((doc) => (doc.visibility === "unit") === (doc.unitLabel !== null), {
    message: "unitLabel is required exactly for unit documents",
  });
export type SeedDocument = z.infer<typeof SeedDocument>;

export const SeedManifest = z.object({
  version: z.literal(1),
  building: z.object({
    name: z.string().min(1),
    city: z.string().min(1),
    unitCount: z.number().int().positive(),
  }),
  documents: z.array(SeedDocument).min(1),
});
export type SeedManifest = z.infer<typeof SeedManifest>;

export const SEED_ROOT = resolve(import.meta.dirname, "../../seed-corpus");

export async function readSeedManifest(): Promise<SeedManifest> {
  const raw: unknown = JSON.parse(await readFile(resolve(SEED_ROOT, "manifest.json"), "utf8"));
  return SeedManifest.parse(raw);
}

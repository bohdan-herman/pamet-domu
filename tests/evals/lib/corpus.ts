// Files the seed corpus (seed-corpus/manifest.json) into building A of a
// fresh DB test world through the real ingestion steps (text → classify by
// rules → chunk_embed → extract → recheck → derive) with an in-memory
// bucket, applying the manifest's type and date before extraction and its
// publication at the end — the same result as `pnpm db:seed`, without a
// running server. Documents marked `seeded: false` (uploaded by hand in the
// demo) are left out unless asked for. Returns document id ↔ manifest key.
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import { createUpload, markUploaded, setPublished } from "@/server/dal/documents";
import { goldExtractor, type Extractor } from "@/server/ingest/extractor";
import { runIngestStep, type PipelineDeps } from "@/server/ingest/pipeline";
import { createLogger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";
import type { Embedder } from "@/server/retrieval/embed";
import { readSeedManifest, SEED_ROOT } from "../../../scripts/lib/seed-manifest.ts";
import { ownerQuery } from "../../support/db";
import type { World } from "../../support/world";
import type { EvalPersona } from "./dataset";

export interface Corpus {
  keyOf: Map<string, string>; // document id → manifest key
  idOf: Map<string, string>; // manifest key → document id
}

export function viewerOf(w: World, persona: EvalPersona): MemberViewer {
  const user =
    persona === "board"
      ? w.users.board
      : persona === "owner12"
        ? w.users.owner
        : w.users.otherOwner;
  const unitIds = persona === "owner12" ? [w.units.a12] : persona === "owner7" ? [w.units.a7] : [];
  return {
    userId: user,
    email: `${user}@test.invalid`,
    name: "Eval",
    buildingId: w.buildingA,
    membershipId: randomUUID(),
    role: persona === "board" ? "board" : "owner",
    unitIds,
    building: { id: w.buildingA, name: "A", city: null, unitCount: 2, viewerBuildingCount: 1 },
  } as MemberViewer;
}

export async function loadSeedCorpus(
  w: World,
  embed: Embedder,
  options: { extractor?: Extractor; includeUnseeded?: boolean } = {},
): Promise<Corpus> {
  const board = viewerOf(w, "board") as BoardViewer;
  const objects = new Map<string, Uint8Array>();
  const queue: IngestMessage[] = [];
  const deps: PipelineDeps = {
    bucket: {
      get: async (key: string) => {
        const bytes = objects.get(key);
        return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
      },
    } as unknown as R2Bucket,
    enqueue: async (message) => {
      queue.push(message);
    },
    embed,
    claude: null,
    transcribe: false,
    models: { classify: "rules", transcribe: "none", extract: "claude-opus-5-5" },
    extractor: options.extractor ?? goldExtractor,
    extractBatch: false,
    limits: { buildingMonthMicroUsd: 2_000_000, globalMonthMicroUsd: 20_000_000 },
    log: createLogger({}, () => undefined),
  };

  const manifest = await readSeedManifest();
  const corpus: Corpus = { keyOf: new Map(), idOf: new Map() };
  for (const doc of manifest.documents) {
    if (doc.seeded === false && !options.includeUnseeded) continue;
    const bytes = new Uint8Array(await readFile(resolve(SEED_ROOT, doc.file)));
    const unitId =
      doc.unitLabel === "12" ? w.units.a12 : doc.unitLabel === "7" ? w.units.a7 : undefined;
    if (doc.unitLabel && !unitId)
      throw new Error(`${doc.key}: unit ${doc.unitLabel} not in the world`);
    const created = await createUpload(board, {
      title: doc.title,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      visibility: doc.visibility,
      ...(unitId ? { unitId } : {}),
    });
    if (!created.ok) throw new Error(`${doc.key}: ${created.code}`);
    objects.set(created.fileKey, bytes);
    const runId = randomUUID();
    if (!(await markUploaded(board, created.documentId, runId))) {
      throw new Error(`${doc.key}: upload not confirmed`);
    }
    queue.push({
      v: 1,
      kind: "ingest",
      requestId: randomUUID(),
      documentId: created.documentId,
      buildingId: w.buildingA,
      actorUserId: board.userId,
      contentVersion: 1,
      step: "text",
      runId,
    });
    for (let message = queue.shift(); message; message = queue.shift()) {
      if (message.step === "extract") {
        // Extraction picks its family from the type; the manifest's is the truth.
        await ownerQuery("update documents set doc_type = $2::doc_type where id = $1", [
          created.documentId,
          doc.docType,
        ]);
      }
      const outcome = await runIngestStep(message, deps);
      if (outcome !== "done") throw new Error(`${doc.key}: ${message.step} ${outcome}`);
    }
    await ownerQuery(
      "update documents set doc_type = $2::doc_type, document_date = $3::date where id = $1",
      [created.documentId, doc.docType, doc.documentDate],
    );
    if (doc.published) await setPublished(board, created.documentId, true);
    corpus.keyOf.set(created.documentId, doc.key);
    corpus.idOf.set(doc.key, created.documentId);
  }
  return corpus;
}

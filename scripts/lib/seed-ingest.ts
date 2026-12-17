// Files the seed corpus into a building (M2.9, M7.1), shared by `pnpm
// db:seed` and `pnpm seed:demo`. Rows are written with the owner role;
// objects go wherever `putObject` sends them; then `ingest` runs or queues
// the ingestion steps. Idempotent: a file already in the building (same
// SHA-256) is skipped; documents marked `seeded: false` are left for a
// hand upload, except `demoReview` ones when the demo template asks for them.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type pg from "pg";
import { SEED_ROOT, type SeedDocument, type SeedManifest } from "./seed-manifest.ts";

export interface FiledDocument {
  id: string;
  doc: SeedDocument;
}

export interface FileCorpusInput {
  db: pg.Client;
  manifest: SeedManifest;
  buildingId: string;
  /** The board member the documents are uploaded by. */
  userId: string;
  putObject: (key: string, bytes: Uint8Array) => Promise<void>;
  /** The demo template files `demoReview` documents too (left in review). */
  includeDemoReview?: boolean;
}

/** Writes the corpus's documents with a pending `text` step; returns the new ones. */
export async function fileCorpus(input: FileCorpusInput): Promise<FiledDocument[]> {
  const { db, manifest, buildingId, userId } = input;
  const filed: FiledDocument[] = [];
  for (const doc of manifest.documents) {
    if (doc.seeded === false && !(input.includeDemoReview && doc.demoReview)) {
      console.log(`${doc.key}: uploaded by hand in the demo, skipped`);
      continue;
    }
    const bytes = await readFile(resolve(SEED_ROOT, doc.file));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = await db.query(
      `select 1 from documents where building_id = $1 and file_sha256 = $2 and deleted_at is null`,
      [buildingId, sha256],
    );
    if (existing.rowCount) {
      console.log(`${doc.key}: already in the building, skipped`);
      continue;
    }
    let unitId: string | null = null;
    if (doc.unitLabel) {
      const unit = await db.query<{ id: string }>(
        `select id from units where building_id = $1 and label = $2`,
        [buildingId, doc.unitLabel],
      );
      unitId = unit.rows[0]?.id ?? null;
      if (!unitId) {
        console.warn(`${doc.key}: unit ${doc.unitLabel} does not exist, skipped`);
        continue;
      }
    }

    const documentId = randomUUID();
    const fileKey = `b/${buildingId}/d/${documentId}/v1.pdf`;
    await input.putObject(fileKey, bytes);
    await db.query("begin");
    await db.query(
      `insert into documents (id, building_id, unit_id, title, doc_type, visibility, status,
         file_key, file_sha256, mime_type, size_bytes, document_date, is_synthetic,
         source_note, uploaded_by_id)
       values ($1, $2, $3, $4, $5, $6, 'uploaded', $7, $8, 'application/pdf', $9, $10, $11, $12, $13)`,
      [
        documentId,
        buildingId,
        unitId,
        doc.title,
        doc.docType,
        doc.visibility,
        fileKey,
        sha256,
        bytes.length,
        doc.documentDate,
        doc.provenance === "synthetic",
        doc.sourceNote,
        userId,
      ],
    );
    await db.query(
      `insert into ingest_steps (document_id, building_id, content_version, step, run_id)
       values ($1, $2, 1, 'text', $3)`,
      [documentId, buildingId, randomUUID()],
    );
    await db.query("commit");
    filed.push({ id: documentId, doc });
  }
  return filed;
}

/** The manifest knows a document's type and date for certain; classification only guesses. */
export async function applyManifestFacts(db: pg.Client, filed: FiledDocument): Promise<void> {
  await db.query(`update documents set doc_type = $2, document_date = $3 where id = $1`, [
    filed.id,
    filed.doc.docType,
    filed.doc.documentDate,
  ]);
}

export async function applyPublication(db: pg.Client, filed: FiledDocument): Promise<void> {
  await db.query(`update documents set published = $2 where id = $1`, [
    filed.id,
    filed.doc.published,
  ]);
}

/** Same derivation as internalToken() in src/server/platform/internal.ts. */
export const internalToken = (secret: string) =>
  createHmac("sha256", secret).update("pamet-domu:internal-dispatch:v1").digest("hex");

/**
 * LOCAL: runs one document's steps through the dev server's internal ingest
 * route, following the chain of pending steps to its end (text → … →
 * extract → recheck → derive), with the manifest's type and date applied
 * before extraction and its publication at the end.
 */
export async function ingestLocally(
  db: pg.Client,
  filed: FiledDocument,
  target: { appUrl: string; token: string; buildingId: string; userId: string },
): Promise<void> {
  for (let step: string | undefined = "text"; step;) {
    if (step === "extract") await applyManifestFacts(db, filed);
    const pendingRun = await db.query<{ run_id: string }>(
      `select run_id from ingest_steps where document_id = $1 and step = $2`,
      [filed.id, step],
    );
    const response = await fetch(`${target.appUrl}/api/internal/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-pd-internal": target.token },
      body: JSON.stringify({
        v: 1,
        kind: "ingest",
        requestId: randomUUID(),
        documentId: filed.id,
        buildingId: target.buildingId,
        actorUserId: target.userId,
        contentVersion: 1,
        step,
        runId: pendingRun.rows[0]?.run_id ?? randomUUID(),
      }),
    });
    const result = (await response.json()) as { outcome?: string };
    if (!response.ok || result.outcome !== "done") {
      throw new Error(
        `${filed.doc.key}: step ${step} answered ${response.status} ${result.outcome}`,
      );
    }
    const next = await db.query<{ step: string }>(
      `select step::text from ingest_steps where document_id = $1 and status = 'pending'`,
      [filed.id],
    );
    step = next.rows[0]?.step;
  }
  await applyPublication(db, filed);
  console.log(`${filed.doc.key}: ingested${filed.doc.published ? " and published" : ""}`);
}

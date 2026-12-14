// pnpm db:seed <buildingId> <board-member-email>
// M2.9, LOCAL ONLY: files the seed corpus (seed-corpus/manifest.json) into an
// existing building as one of its board members, and runs each document
// through the real ingestion steps of the running dev server (`pnpm dev`):
// objects go to the local R2 (Miniflare state shared with `next dev`), rows
// are written with the local owner role, and every step is POSTed to
// /api/internal/ingest with the internal dispatch token, following the
// chain of pending steps to its end (M4: extract → recheck → derive). The
// manifest's type and date are applied before extraction, its publication
// at the end. Idempotent: a file already in the building (same SHA-256) is
// skipped; documents marked `seeded: false` are left for a hand upload.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { getPlatformProxy } from "wrangler";
import { LOCAL_OWNER_URL } from "./lib/db-admin.ts";
import { readSeedManifest, SEED_ROOT } from "./lib/seed-manifest.ts";

const [buildingId = "", email = ""] = process.argv.slice(2);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
if (!UUID.test(buildingId) || !email.includes("@")) {
  console.error("Usage: pnpm db:seed <buildingId> <board-member-email>");
  process.exit(2);
}
if (process.env.DATABASE_URL_OWNER) {
  console.error("db:seed is local only: unset DATABASE_URL_OWNER.");
  process.exit(2);
}
const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) {
  console.error("BETTER_AUTH_SECRET is missing (.dev.vars).");
  process.exit(2);
}
const appUrl = process.env.SEED_APP_URL ?? "http://localhost:3002";
// Same derivation as internalToken() in src/server/platform/internal.ts.
const token = createHmac("sha256", secret).update("pamet-domu:internal-dispatch:v1").digest("hex");

const manifest = await readSeedManifest();
const db = new pg.Client({ connectionString: LOCAL_OWNER_URL });
await db.connect();
const { env, dispose } = await getPlatformProxy<{ DOCS_BUCKET: R2Bucket }>({ persist: true });

try {
  const board = await db.query<{ user_id: string }>(
    `select m.user_id from memberships m join auth_users u on u.id = m.user_id
      where m.building_id = $1 and lower(u.email) = lower($2)
        and m.status = 'active' and m.role = 'board'`,
    [buildingId, email],
  );
  const userId = board.rows[0]?.user_id;
  if (!userId) throw new Error("No active board member with that e-mail in the building.");

  for (const doc of manifest.documents) {
    if (doc.seeded === false) {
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
    await env.DOCS_BUCKET.put(fileKey, bytes, { httpMetadata: { contentType: "application/pdf" } });
    const runId = randomUUID();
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
      [documentId, buildingId, runId],
    );
    await db.query("commit");

    for (let step: string | undefined = "text"; step;) {
      if (step === "extract") {
        // The manifest knows the type and date for certain; rules only guess.
        await db.query(`update documents set doc_type = $2, document_date = $3 where id = $1`, [
          documentId,
          doc.docType,
          doc.documentDate,
        ]);
      }
      const pendingRun = await db.query<{ run_id: string }>(
        `select run_id from ingest_steps where document_id = $1 and step = $2`,
        [documentId, step],
      );
      const response = await fetch(`${appUrl}/api/internal/ingest`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-pd-internal": token },
        body: JSON.stringify({
          v: 1,
          kind: "ingest",
          requestId: randomUUID(),
          documentId,
          buildingId,
          actorUserId: userId,
          contentVersion: 1,
          step,
          runId: pendingRun.rows[0]?.run_id ?? randomUUID(),
        }),
      });
      const result = (await response.json()) as { outcome?: string };
      if (!response.ok || result.outcome !== "done") {
        throw new Error(`${doc.key}: step ${step} answered ${response.status} ${result.outcome}`);
      }
      const next = await db.query<{ step: string }>(
        `select step::text from ingest_steps where document_id = $1 and status = 'pending'`,
        [documentId],
      );
      step = next.rows[0]?.step;
    }

    await db.query(`update documents set published = $2 where id = $1`, [
      documentId,
      doc.published,
    ]);
    console.log(`${doc.key}: ingested${doc.published ? " and published" : ""}`);
  }
} finally {
  await dispose();
  await db.end();
}

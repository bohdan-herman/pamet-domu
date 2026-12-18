// pnpm db:seed <buildingId> <board-member-email>
// M2.9, LOCAL ONLY: files the seed corpus (seed-corpus/manifest.json) into an
// existing building as one of its board members, and runs each document
// through the real ingestion steps of the running dev server (`pnpm dev`):
// objects go to the local R2 (Miniflare state shared with `next dev`), rows
// are written with the local owner role, and every step is POSTed to
// /api/internal/ingest with the internal dispatch token (scripts/lib/seed-ingest.ts).
import pg from "pg";
import { getPlatformProxy } from "wrangler";
import { LOCAL_OWNER_URL } from "./lib/db-admin.ts";
import { fileCorpus, ingestLocally, internalToken } from "./lib/seed-ingest.ts";
import { readSeedManifest } from "./lib/seed-manifest.ts";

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

  const filed = await fileCorpus({
    db,
    manifest,
    buildingId,
    userId,
    putObject: async (key, bytes) => {
      await env.DOCS_BUCKET.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    },
  });
  const target = { appUrl, token: internalToken(secret), buildingId, userId };
  for (const document of filed) await ingestLocally(db, document, target);
} finally {
  await dispose();
  await db.end();
}

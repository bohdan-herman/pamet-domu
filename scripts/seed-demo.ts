// pnpm seed:demo [--remote <preview|production>]
// M7.1: builds the demo template "Dům U Tří lip" that every visitor's
// private copy is cloned from (ADR 0011). Idempotent: an existing template
// is completed, never duplicated.
//
//  1. Owner SQL: the template building (is_demo_template), its 48 units and
//     three template members with no credentials (nobody signs in to the
//     template): Marek Hájek (board), Jana Vlčková (unit 12), Petr Šimek
//     (unit 7); one announcement and one request from Petr.
//  2. The seed corpus filed as Marek (scripts/lib/seed-ingest.ts).
//  3. Ingestion. LOCAL (default; needs `pnpm dev` with CLAUDE_MODE=off and
//     fake embeddings, so it costs nothing): every step through the dev
//     server's internal route, gold labels standing in for extraction.
//     REMOTE (an operator step the author approves, docs/infra/cloudflare.md
//     § Demo template): objects go to the EU bucket with `wrangler r2 object
//     put --remote`, the deployed Worker queues the steps
//     (POST /api/admin/demo/template {"action":"ingest"}), and its consumer
//     runs them with Workers AI embeddings and live Claude (paid; with
//     AI_EXTRACT_BATCH=on, extraction through Message Batches).
//  4. Finalize: the template board confirms every verified field, so the
//     copies start with confirmed registers and deadlines
//     (POST /api/admin/demo/template {"action":"finalize"}), except the
//     manifest's `demoReview` document (the November 2026 gas report), which
//     stays in "Ke kontrole" for the demo script's review step (M-11).
//  5. The story: the two defects due in March 2026 were fixed early. Every
//     date stays as its document states it; a copy counts confirmed
//     deadlines already past on its day as done on their day, except "Příští
//     revize: Plyn", which the report in review settles (design re-check
//     N-1, migration 20261217300200).
//
// Remote: pnpm db:owner preview pnpm seed:demo --remote preview, with
// BASE_URL=<the Worker's URL> and ADMIN_JOBS_TOKEN=<its secret> set.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { getPlatformProxy } from "wrangler";
import { postAdmin } from "./lib/admin-client.ts";
import { LOCAL_OWNER_URL } from "./lib/db-admin.ts";
import {
  applyManifestFacts,
  applyPublication,
  fileCorpus,
  ingestLocally,
  internalToken,
  type FiledDocument,
} from "./lib/seed-ingest.ts";
import { readSeedManifest, SEED_ROOT } from "./lib/seed-manifest.ts";

const args = process.argv.slice(2);
const remote = args[0] === "--remote" ? args[1] : undefined;
if (args.length > 0 && remote !== "preview" && remote !== "production") {
  console.error("Usage: pnpm seed:demo [--remote <preview|production>]");
  process.exit(2);
}
const ownerUrl = remote ? process.env.DATABASE_URL_OWNER : LOCAL_OWNER_URL;
if (!ownerUrl) {
  console.error("--remote runs through `pnpm db:owner <target>` (DATABASE_URL_OWNER).");
  process.exit(2);
}
if (!remote && process.env.DATABASE_URL_OWNER) {
  console.error("A local run must not see DATABASE_URL_OWNER: add --remote <target>.");
  process.exit(2);
}

const UNIT_COUNT = 48;
const MEMBERS = [
  { key: "marek", name: "Marek Hájek", role: "board", unit: null },
  { key: "jana", name: "Jana Vlčková", role: "owner", unit: "12" },
  { key: "petr", name: "Petr Šimek", role: "owner", unit: "7" },
] as const;
type MemberKey = (typeof MEMBERS)[number]["key"];

const manifest = await readSeedManifest();
const db = new pg.Client({ connectionString: ownerUrl });
await db.connect();

/** The template and its members, created on the first run. */
async function ensureTemplate(): Promise<{ buildingId: string; users: Record<MemberKey, string> }> {
  const users = {} as Record<MemberKey, string>;
  for (const member of MEMBERS) {
    // Reserved TLD (RFC 2606): never deliverable, never a real person.
    const email = `${member.key}.template@demo.invalid`;
    const found = await db.query<{ id: string }>(`select id from auth_users where email = $1`, [
      email,
    ]);
    const id = found.rows[0]?.id ?? randomUUID();
    // Template members never have credentials: an account with a password
    // under the demo domain was claimed by someone else (security review L5).
    const claimed = await db.query(`select 1 from auth_accounts where user_id = $1`, [id]);
    if (claimed.rowCount) {
      throw new Error(`${email} has credentials; refusing to make it a template member`);
    }
    if (!found.rows[0]) {
      await db.query(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
        id,
        member.name,
        email,
      ]);
    }
    users[member.key] = id;
  }

  const existing = await db.query<{ id: string }>(
    `select id from buildings where is_demo_template`,
  );
  const known = existing.rows[0]?.id;
  if (known) return { buildingId: known, users };

  const buildingId = randomUUID();
  await db.query("begin");
  await db.query(
    `insert into buildings (id, name, city, created_by_id, is_demo_template)
     values ($1, $2, $3, $4, true)`,
    [buildingId, manifest.building.name, manifest.building.city, users.marek],
  );
  await db.query(
    `insert into units (building_id, label, share_numerator, share_denominator)
     select $1, n::text, 1, $2 from generate_series(1, $2) n`,
    [buildingId, UNIT_COUNT],
  );
  for (const member of MEMBERS) {
    const membership = await db.query<{ id: string }>(
      `insert into memberships (building_id, user_id, role, status)
       values ($1, $2, $3, 'active') returning id`,
      [buildingId, users[member.key], member.role],
    );
    if (member.unit) {
      await db.query(
        `insert into unit_owners (building_id, membership_id, unit_id)
         select $1, $2, id from units where building_id = $1 and label = $3`,
        [buildingId, membership.rows[0]?.id, member.unit],
      );
    }
  }
  await db.query(
    `insert into announcements (building_id, author_id, title, body)
     values ($1, $2, 'Odečty vodoměrů 14. ledna',
             'Ve čtvrtek 14. ledna od 8 do 12 h projde technik všechny byty kvůli odečtu vodoměrů. Pokud nebudete doma, nechte prosím klíč u souseda nebo se ozvěte výboru.')`,
    [buildingId, users.marek],
  );
  const request = await db.query<{ id: string }>(
    `insert into requests (building_id, author_id, subject, idempotency_key)
     values ($1, $2, 'Kolo ve sklepě', gen_random_uuid()) returning id`,
    [buildingId, users.petr],
  );
  await db.query(
    `insert into request_messages (request_id, building_id, author_id, body)
     values ($1, $2, $3, 'Dobrý den, smím si nechávat kolo v kójí ve sklepě, nebo jen v kolárně? Děkuji, Petr Šimek, jednotka 7.')`,
    [request.rows[0]?.id, buildingId, users.petr],
  );
  await db.query("commit");
  console.log(`template created: ${buildingId}`);
  return { buildingId, users };
}

/** The template's `demoReview` documents, by the manifest files' SHA-256. */
async function demoReviewIds(buildingId: string): Promise<string[]> {
  const hashes: string[] = [];
  for (const doc of manifest.documents) {
    if (!doc.demoReview) continue;
    const bytes = await readFile(resolve(SEED_ROOT, doc.file));
    hashes.push(createHash("sha256").update(bytes).digest("hex"));
  }
  const { rows } = await db.query<{ id: string }>(
    `select id from documents
      where building_id = $1 and file_sha256 = any($2) and deleted_at is null`,
    [buildingId, hashes],
  );
  return rows.map((row) => row.id);
}

/** The template's story: the defects due in March 2026 were fixed early. Idempotent. */
async function settleStory(buildingId: string): Promise<void> {
  const { rowCount } = await db.query(
    `update obligations set status = 'done', completed_at = timestamptz '2026-03-20 10:00+01'
      where building_id = $1 and source = 'defect_fix' and due_on = date '2026-03-31'
        and status = 'open'`,
    [buildingId],
  );
  console.log(`story: ${rowCount ?? 0} defects marked fixed`);
}

async function waitForIngestion(filed: FiledDocument[]): Promise<void> {
  const ids = filed.map((f) => f.id);
  for (;;) {
    const { rows } = await db.query<{ pending: number; failed: number }>(
      `select count(*) filter (where status = 'pending')::int as pending,
              count(*) filter (where status = 'failed')::int as failed
         from ingest_steps where document_id = any($1::uuid[])`,
      [ids],
    );
    const pending = rows[0]?.pending ?? 0;
    console.log(`ingestion: ${pending} steps pending, ${rows[0]?.failed ?? 0} failed`);
    if (pending === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}

async function admin(body: {
  action: "ingest" | "finalize";
  keepInReview?: string[];
}): Promise<unknown> {
  const response = await postAdmin("/api/admin/demo/template", body);
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${body.action}: ${response.status} ${JSON.stringify(json)}`);
  return json;
}

try {
  const { buildingId, users } = await ensureTemplate();

  if (!remote) {
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) throw new Error("BETTER_AUTH_SECRET is missing (.dev.vars).");
    const { env, dispose } = await getPlatformProxy<{ DOCS_BUCKET: R2Bucket }>({ persist: true });
    try {
      const filed = await fileCorpus({
        db,
        manifest,
        buildingId,
        userId: users.marek,
        includeDemoReview: true,
        putObject: async (key, bytes) => {
          await env.DOCS_BUCKET.put(key, bytes, {
            httpMetadata: { contentType: "application/pdf" },
          });
        },
      });
      const target = {
        appUrl: process.env.SEED_APP_URL ?? "http://localhost:3002",
        token: internalToken(secret),
        buildingId,
        userId: users.marek,
      };
      for (const document of filed) await ingestLocally(db, document, target);
    } finally {
      await dispose();
    }
    process.env.BASE_URL ??= process.env.SEED_APP_URL ?? "http://localhost:3002";
  } else {
    const bucket = remote === "production" ? "pamet-domu-docs" : "pamet-domu-docs-preview";
    const dir = await mkdtemp(join(tmpdir(), "seed-demo-"));
    try {
      const filed = await fileCorpus({
        db,
        manifest,
        buildingId,
        userId: users.marek,
        includeDemoReview: true,
        putObject: async (key, bytes) => {
          const path = join(dir, "object.pdf");
          await writeFile(path, bytes);
          const put = spawnSync(
            "pnpm",
            [
              "exec",
              "wrangler",
              "r2",
              "object",
              "put",
              `${bucket}/${key}`,
              "--file",
              path,
              "--content-type",
              "application/pdf",
              "--jurisdiction",
              "eu",
              "--remote",
            ],
            { stdio: "inherit" },
          );
          if (put.status !== 0) throw new Error(`upload of ${key} failed`);
        },
      });
      console.log(await admin({ action: "ingest" }));
      await waitForIngestion(filed);
      for (const document of filed) {
        await applyManifestFacts(db, document);
        await applyPublication(db, document);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  console.log(
    "finalize:",
    await admin({ action: "finalize", keepInReview: await demoReviewIds(buildingId) }),
  );
  await settleStory(buildingId);
} finally {
  await db.end();
}

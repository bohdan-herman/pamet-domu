// M2 end to end below the UI, against real Postgres: upload → confirm →
// the ingestion steps (fake R2, fake embedder, Claude off) → review →
// publish → an owner sees it. Also: step idempotency (a redelivered message
// is skipped), duplicates (AC8), the server-side checksum (ADR 0007), keyset
// paging, and a forged viewer getting nothing (threat T6, SQL half).
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import {
  createUpload,
  type Cursor,
  decodeCursor,
  getDocumentDetail,
  listDocuments,
  loadDrive,
  markUploaded,
  PAGE_SIZE,
  setPublished,
} from "@/server/dal/documents";
import { goldExtractor } from "@/server/ingest/extractor";
import { runIngestStep, type PipelineDeps } from "@/server/ingest/pipeline";
import { createLogger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";
import { fakeEmbedder } from "@/server/retrieval/embed";
import { textPdf } from "../../scripts/lib/text-pdf.ts";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
let board: BoardViewer;
let owner: MemberViewer;

const viewer = (userId: string, role: "board" | "owner", unitIds: string[] = []) => ({
  userId,
  email: `${userId}@test.invalid`,
  name: "Test",
  buildingId: w.buildingA,
  membershipId: randomUUID(),
  role,
  unitIds,
  building: { id: w.buildingA, name: "A", city: null, unitCount: 2, viewerBuildingCount: 1 },
  demo: null,
});

beforeAll(async () => {
  w = await createWorld();
  board = viewer(w.users.board, "board") as BoardViewer;
  owner = viewer(w.users.owner, "owner", [w.units.a12]);
});

// ─── fakes ──────────────────────────────────────────────────────────────────

const objects = new Map<string, Uint8Array>();
const bucket = {
  get: async (key: string) => {
    const bytes = objects.get(key);
    return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
  },
} as unknown as R2Bucket;

const queue: IngestMessage[] = [];
const deps: PipelineDeps = {
  bucket,
  enqueue: async (message) => {
    queue.push(message);
  },
  embed: fakeEmbedder,
  claude: null,
  transcribe: false,
  models: {
    classify: "claude-haiku-5-5",
    transcribe: "claude-haiku-5-5",
    extract: "claude-opus-5-5",
  },
  extractor: goldExtractor,
  extractBatch: false,
  limits: { buildingMonthMicroUsd: 2_000_000, globalMonthMicroUsd: 20_000_000 },
  log: createLogger({}, () => undefined),
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const lines = (n: number, text: string) => Array.from({ length: n }, (_, i) => `${text} ${i + 1}.`);
const bylaws = () =>
  textPdf([
    [
      "STANOVY SPOLECENSTVI VLASTNIKU",
      "Cl. 1 Zakladni ustanoveni",
      ...lines(30, "Ustanoveni o sprave domu"),
    ],
    ["Cl. 2 Organy spolecenstvi", ...lines(30, "Shromazdeni vlastniku rozhoduje")],
  ]);

async function upload(bytes: Uint8Array, visibility: "owners" | "board" = "owners") {
  const created = await createUpload(board, {
    title: `Upload ${randomUUID().slice(0, 8)}`,
    sizeBytes: bytes.length,
    sha256: sha256(bytes),
    visibility,
  });
  if (!created.ok) throw new Error(created.code);
  objects.set(created.fileKey, bytes);
  const runId = randomUUID();
  expect(await markUploaded(board, created.documentId, runId)).toBe(true);
  const message: IngestMessage = {
    v: 1,
    kind: "ingest",
    requestId: randomUUID(),
    documentId: created.documentId,
    buildingId: w.buildingA,
    actorUserId: board.userId,
    contentVersion: 1,
    step: "text",
    runId,
  };
  return { documentId: created.documentId, message };
}

/** Runs queued messages until the queue is empty; returns the outcomes. */
async function drain(first: IngestMessage) {
  const outcomes: string[] = [];
  queue.push(first);
  for (let message = queue.shift(); message; message = queue.shift()) {
    outcomes.push(`${message.step}:${await runIngestStep(message, deps)}`);
  }
  return outcomes;
}

// ─── tests ──────────────────────────────────────────────────────────────────

describe("upload → ingestion → publication (US-04, US-05)", () => {
  let documentId: string;
  let first: IngestMessage;

  beforeAll(async () => {
    ({ documentId, message: first } = await upload(bylaws()));
  });

  it("runs every step (bylaws: nothing to extract), then waits for review", async () => {
    expect(await drain(first)).toEqual([
      "text:done",
      "classify:done",
      "chunk_embed:done",
      "extract:done",
      "derive:done",
    ]);
    const [doc] = await ownerQuery<{
      status: string;
      page_count: number;
      doc_type: string;
      text_source: string;
    }>("select status, page_count, doc_type, text_source from documents where id = $1", [
      documentId,
    ]);
    expect(doc).toEqual({
      status: "review",
      page_count: 2,
      doc_type: "bylaws",
      text_source: "pdf_text",
    });
    const [chunks] = await ownerQuery<{ n: number; embedded: number }>(
      `select count(*)::int as n, count(embedding)::int as embedded from chunks where document_id = $1`,
      [documentId],
    );
    expect(chunks?.n).toBeGreaterThan(0);
    expect(chunks?.embedded).toBe(chunks?.n);
  });

  it("skips a redelivered message for a finished step", async () => {
    expect(await runIngestStep(first, deps)).toBe("skipped");
    expect(queue).toEqual([]);
  });

  it("keeps an unpublished document from owners, then shows it once published", async () => {
    const before = await listDocuments(owner, {}, null);
    expect(before.items.map((d) => d.id)).not.toContain(documentId);
    expect(await getDocumentDetail(owner, documentId)).toBeNull();

    expect(await setPublished(board, documentId, true)).toMatchObject({ ok: true, audience: 2 });
    const after = await loadDrive(owner, {});
    expect(after.items.map((d) => d.id)).toContain(documentId);
    expect(after.units).toEqual([]); // owners never get the unit list
    const detail = await getDocumentDetail(owner, documentId);
    expect(detail).toMatchObject({ id: documentId, published: true, steps: [] });
  });

  it("gives the board the steps and the units on the detail page", async () => {
    const detail = await getDocumentDetail(board, documentId);
    expect(detail?.steps.map((s) => [s.step, s.status])).toEqual([
      ["text", "done"],
      ["classify", "done"],
      ["chunk_embed", "done"],
      ["extract", "done"],
      ["derive", "done"],
    ]);
    expect(detail?.units.map((u) => u.label).sort()).toEqual(["12", "7"]);
  });

  it("reports the same file again as a duplicate (AC8)", async () => {
    const bytes = bylaws();
    const again = await createUpload(board, {
      title: "Again",
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      visibility: "owners",
    });
    expect(again).toMatchObject({ ok: false, code: "duplicate", existing: { id: documentId } });
  });
});

describe("upload edge cases", () => {
  it("replaces an abandoned upload of the same file", async () => {
    const input = {
      title: "Smlouva",
      sizeBytes: 10,
      sha256: "d".repeat(64),
      visibility: "board" as const,
    };
    const first = await createUpload(board, input);
    const second = await createUpload(board, input);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.documentId).not.toBe(first.documentId);
    const [old] = await ownerQuery<{ deleted: boolean }>(
      "select deleted_at is not null as deleted from documents where id = $1",
      [first.documentId],
    );
    expect(old?.deleted).toBe(true);
  });

  it("fails the document when the stored file does not match the declared hash", async () => {
    const bytes = textPdf([lines(10, "Smlouva o dilo na vymenu oken")]);
    const { documentId, message } = await upload(bytes, "board");
    const tampered = bytes.slice();
    const at = tampered.length - 2;
    tampered[at] = (tampered[at] ?? 0) ^ 1;
    const key = [...objects.keys()].find((k) => k.includes(documentId));
    if (!key) throw new Error("object not stored");
    objects.set(key, tampered);

    expect(await drain(message)).toEqual(["text:failed"]);
    const [doc] = await ownerQuery<{ status: string; processing_error: string }>(
      "select status, processing_error from documents where id = $1",
      [documentId],
    );
    expect(doc).toEqual({ status: "failed", processing_error: "checksum_mismatch" });
  });

  it("fails a PDF without a text layer when transcription is off", async () => {
    const { documentId, message } = await upload(textPdf([["12"], ["3 / 4"]]), "board");
    expect(await drain(message)).toEqual(["text:failed"]);
    const [doc] = await ownerQuery<{ processing_error: string }>(
      "select processing_error from documents where id = $1",
      [documentId],
    );
    expect(doc?.processing_error).toBe("no_text_layer");
  });
});

describe("drive paging (keyset)", () => {
  it("walks every live document once, newest first, across equal timestamps", async () => {
    await ownerQuery(
      `insert into documents (building_id, title, visibility, status, file_key, file_sha256,
         mime_type, size_bytes, created_at, uploaded_by_id)
       select $1::uuid, 'Paged ' || n, 'board', 'review',
              'b/' || $4::text || '/d/' || gen_random_uuid() || '/v1.pdf',
              encode(sha256(convert_to($4::text || n, 'UTF8')), 'hex'), 'application/pdf', 1,
              '2020-01-01T00:00:00.000Z', $2::uuid
         from generate_series(1, $3::int) as n`,
      [w.buildingA, w.users.board, PAGE_SIZE + 5, w.buildingA],
    );
    const seen: string[] = [];
    let cursor: Cursor | null = null;
    do {
      const page = await listDocuments(board, {}, cursor);
      seen.push(...page.items.map((d) => d.id));
      cursor = decodeCursor(page.nextCursor ?? undefined);
    } while (cursor);
    const live = await ownerQuery<{ id: string }>(
      "select id from documents where building_id = $1 and deleted_at is null order by created_at desc, id desc",
      [w.buildingA],
    );
    expect(seen).toEqual(live.map((r) => r.id));
  });

  it("rejects a tampered cursor", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(Buffer.from('{"t":"x","id":"y"}').toString("base64url"))).toBeNull();
  });
});

describe("a forged viewer gets nothing (T6)", () => {
  it("lists, opens and uploads nothing in a building it does not belong to", async () => {
    const forged = { ...board, userId: w.users.outsider } as BoardViewer;
    expect((await listDocuments(forged, {}, null)).items).toEqual([]);
    expect(await getDocumentDetail(forged, w.documents.owners)).toBeNull();
    await expect(
      createUpload(forged, {
        title: "x",
        sizeBytes: 1,
        sha256: "e".repeat(64),
        visibility: "board",
      }),
    ).rejects.toThrow();
  });

  it("keeps board-only documents from owners even with a forged role", async () => {
    const promoted = { ...owner, role: "board" } as BoardViewer;
    expect(await getDocumentDetail(promoted, w.documents.board)).toBeNull();
    expect((await listDocuments(promoted, {}, null)).items.map((d) => d.id)).not.toContain(
      w.documents.board,
    );
  });
});

describe("uploads inside a visitor's demo copy (security review M1)", () => {
  it("never reach Claude: rules, no transcription, gold labels only", async () => {
    // World building B is a demo copy; its board member is `otherBoard`.
    const demoBoard = {
      ...viewer(w.users.otherBoard, "board"),
      buildingId: w.buildingB,
      building: { id: w.buildingB, name: "B", city: null, unitCount: 1, viewerBuildingCount: 1 },
    } as BoardViewer;
    const bytes = bylaws();
    const created = await createUpload(demoBoard, {
      title: `Demo upload ${randomUUID().slice(0, 8)}`,
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      visibility: "owners",
    });
    if (!created.ok) throw new Error(created.code);
    objects.set(created.fileKey, bytes);
    const runId = randomUUID();
    expect(await markUploaded(demoBoard, created.documentId, runId)).toBe(true);

    const touched: string[] = [];
    const claude = new Proxy(
      {},
      {
        get: (_target, property) => {
          touched.push(String(property));
          throw new Error("Claude must not be called in a demo copy");
        },
      },
    ) as NonNullable<PipelineDeps["claude"]>;
    const live: PipelineDeps = {
      ...deps,
      claude,
      transcribe: true,
      extractor: {
        kind: "scripted",
        pass1: async () => {
          touched.push("pass1");
          return { ok: false, reason: "not_extracted" };
        },
        recheck: null,
      },
    };
    const pending: IngestMessage[] = [
      {
        v: 1,
        kind: "ingest",
        requestId: randomUUID(),
        documentId: created.documentId,
        buildingId: w.buildingB,
        actorUserId: demoBoard.userId,
        contentVersion: 1,
        step: "text",
        runId,
      },
    ];
    const outcomes: string[] = [];
    for (let message = pending.shift(); message; message = pending.shift()) {
      outcomes.push(
        `${message.step}:${await runIngestStep(message, {
          ...live,
          enqueue: async (next) => {
            pending.push(next);
          },
        })}`,
      );
    }
    expect(outcomes).toEqual([
      "text:done",
      "classify:done",
      "chunk_embed:done",
      "extract:done",
      "derive:done",
    ]);
    expect(touched).toEqual([]);
  });
});

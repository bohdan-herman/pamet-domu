// M4 end to end below the UI, against real Postgres with a scripted model:
// an inspection report goes through extract (pass 1 + the deterministic
// verifier) → recheck (a scripted citation for the one unverified field) →
// derive (register row and deadlines) → board review (bulk confirm, single
// confirm, edit, reject, undo) → an owner sees the confirmed deadline and
// not the pending defect. Also: a refusal leaves the partial state and the
// retry; supersession marks the old resolution's chunks.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import { parseFamilyOutput } from "@/server/ai/schemas/extraction";
import { createUpload, markUploaded, setPublished } from "@/server/dal/documents";
import { listInspections, listObligations } from "@/server/dal/registers";
import {
  confirmVerified,
  decideSupersession,
  listReviewQueue,
  loadDocumentReview,
  resetFields,
  retryExtraction,
  reviewField,
} from "@/server/dal/review";
import type { Extractor } from "@/server/ingest/extractor";
import { runIngestStep, type PipelineDeps } from "@/server/ingest/pipeline";
import { createLogger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";
import { fakeEmbedder } from "@/server/retrieval/embed";
import { textPdf } from "../../scripts/lib/text-pdf.ts";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, randomHex, type World } from "../support/world";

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

// ─── the document and the scripted model ───────────────────────────────────

const REPORT = [
  [
    "ZPRAVA O REVIZI PLYNOVEHO ZARIZENI",
    "Datum revize: 18. 11. 2025",
    "Vysledek: zarizeni je schopno bezpecneho provozu s vyhradami.",
    "Zjistene zavady:",
    "1. Netesnost na uzaveru plynu ve 3. NP, odstranit do 31. 1. 2027.",
  ],
  ["Pristi revize do 18. 11. 2026.", "Revizni technik: Ing. Petr Novak"],
];

const f = <T>(value: T, quote: string, page = 1) => ({ value, quote, page });

const scripted = (overrides: { refuse?: boolean } = {}): Extractor => ({
  kind: "scripted",
  pass1: async () => {
    if (overrides.refuse) return { ok: false, reason: "refusal" };
    const output = parseFamilyOutput("inspection", {
      equipment: f("gas", "ZPRAVA O REVIZI PLYNOVEHO ZARIZENI"),
      performedOn: f("2025-11-18", "Datum revize: 18. 11. 2025"),
      result: f(
        "pass_with_defects",
        "Vysledek: zarizeni je schopno bezpecneho provozu s vyhradami.",
      ),
      // The quote is not in the document: unverified, so the recheck runs.
      nextDueOn: f("2026-11-18", "next inspection in November 2026", 2),
      inspectorName: f("Ing. Petr Novak", "Revizni technik: Ing. Petr Novak", 2),
      defects: [
        {
          description: f(
            "Netesnost na uzaveru plynu ve 3. NP",
            "1. Netesnost na uzaveru plynu ve 3. NP, odstranit do 31. 1. 2027.",
          ),
          fixBy: f("2027-01-31", "odstranit do 31. 1. 2027"),
        },
      ],
    });
    if (!output) throw new Error("the script must parse");
    return { ok: true, output, aiCallId: null };
  },
  recheck: async (_ai, request) => {
    const evidence = request.blocks.find((b) => b.text.includes("Pristi revize")) ?? null;
    return { ok: true, verdict: "confirmed", evidence, aiCallId: randomUUID() };
  },
});

// ─── fakes ─────────────────────────────────────────────────────────────────

const objects = new Map<string, Uint8Array>();
const bucket = {
  get: async (key: string) => {
    const bytes = objects.get(key);
    return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
  },
} as unknown as R2Bucket;

const queue: IngestMessage[] = [];
const depsWith = (extractor: Extractor): PipelineDeps => ({
  bucket,
  enqueue: async (message) => {
    queue.push(message);
  },
  embed: fakeEmbedder,
  claude: null,
  transcribe: false,
  models: { classify: "m", transcribe: "m", extract: "m" },
  extractor,
  extractBatch: false,
  limits: { buildingMonthMicroUsd: 2_000_000, globalMonthMicroUsd: 20_000_000 },
  log: createLogger({}, () => undefined),
});

async function upload(lines: string[][], visibility: "owners" | "board" = "owners") {
  // A reference line keeps every upload unique: the drive refuses a file it already has.
  const bytes = textPdf([...lines, [`Ref. ${randomUUID()}`]]);
  const created = await createUpload(board, {
    title: `Report ${randomUUID().slice(0, 8)}`,
    sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    visibility,
  });
  if (!created.ok) throw new Error(created.code);
  objects.set(created.fileKey, bytes);
  const runId = randomUUID();
  await markUploaded(board, created.documentId, runId);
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

async function drain(first: IngestMessage, deps: PipelineDeps) {
  const outcomes: string[] = [];
  queue.push(first);
  for (let message = queue.shift(); message; message = queue.shift()) {
    outcomes.push(`${message.step}:${await runIngestStep(message, deps)}`);
  }
  return outcomes;
}

// ─── tests ─────────────────────────────────────────────────────────────────

describe("extraction → recheck → derive → review (US-07, US-09)", () => {
  let documentId: string;

  beforeAll(async () => {
    const uploaded = await upload(REPORT);
    documentId = uploaded.documentId;
    expect(await drain(uploaded.message, depsWith(scripted()))).toEqual([
      "text:done",
      "classify:done",
      "chunk_embed:done",
      "extract:done",
      "recheck:done",
      "derive:done",
    ]);
    // Only a processed document can be published (documents_published_chk).
    expect(await setPublished(board, documentId, true)).toMatchObject({ ok: true });
  });

  it("verifies quotes in code and confirms the rest only by a checked citation", async () => {
    const review = await loadDocumentReview(board, documentId);
    const by = Object.fromEntries((review?.fields ?? []).map((x) => [x.fieldKey, x]));
    expect(by["inspection.performed_on"]?.verification).toMatch(/^verified_/);
    expect(by["defect.fix_by"]?.verification).toMatch(/^verified_/);
    expect(by["inspection.next_due_on"]).toMatchObject({
      verification: "verified_by_citation",
      detail: "cited",
      pageNo: 2,
    });
    expect(review?.document.status).toBe("review");
  });

  it("derives the register row and deadlines, all pending", async () => {
    const inspections = await listInspections(board);
    expect(inspections.find((i) => i.documentId === documentId)).toMatchObject({
      equipment: "gas",
      performedOn: "2025-11-18",
      nextDueOn: "2026-11-18",
      defectsCount: 1,
      reviewStatus: "pending",
    });
    const mine = (await listObligations(board)).filter((o) => o.document?.id === documentId);
    expect(mine.map((o) => [o.source, o.dueOn, o.visibility, o.reviewStatus])).toEqual([
      ["inspection_due", "2026-11-18", "owners", "pending"],
      ["defect_fix", "2027-01-31", "board", "pending"],
    ]);
    expect((await listInspections(owner)).map((i) => i.documentId)).not.toContain(documentId);
  });

  it("puts the document in the review queue with its pending count", async () => {
    const item = (await listReviewQueue(board)).find((q) => q.documentId === documentId);
    expect(item).toMatchObject({ pending: 7, unverified: 0 });
  });

  it("bulk-confirms only deterministic matches, and undoes it", async () => {
    const result = await confirmVerified(board, documentId);
    if (!result.ok) throw new Error(result.code);
    const review = await loadDocumentReview(board, documentId);
    const cited = review?.fields.find((x) => x.fieldKey === "inspection.next_due_on");
    expect(result.fieldIds.length).toBeGreaterThan(0);
    expect(result.fieldIds).not.toContain(cited?.id); // never by citation in bulk
    const undone = await resetFields(board, documentId, result.fieldIds);
    expect(undone.ok).toBe(true);
    const after = await loadDocumentReview(board, documentId);
    expect(after?.fields.every((x) => x.reviewStatus === "pending")).toBe(true);
  });

  it("confirms the inspection, creating the owner-visible deadline", async () => {
    const bulk = await confirmVerified(board, documentId);
    if (!bulk.ok) throw new Error(bulk.code);
    const review = await loadDocumentReview(board, documentId);
    // Whatever the verifier left pending (a judgement call) is confirmed one by one.
    for (const left of review?.fields.filter(
      (x) => x.reviewStatus === "pending" && x.fieldKey !== "inspection.next_due_on",
    ) ?? []) {
      await reviewField(board, { fieldId: left.id, action: "confirm" });
    }
    const cited = review?.fields.find((x) => x.fieldKey === "inspection.next_due_on");
    const result = await reviewField(board, { fieldId: cited?.id ?? "", action: "confirm" });
    expect(result).toMatchObject({
      ok: true,
      newDeadlines: [{ source: "inspection_due", dueOn: "2026-11-18" }],
    });
    const seen = await listObligations(owner);
    expect(seen.filter((o) => o.document?.id === documentId).map((o) => o.source)).toEqual([
      "inspection_due",
    ]);
    const [doc] = await ownerQuery<{ status: string }>(
      "select status from documents where id = $1",
      [documentId],
    );
    expect(doc?.status).toBe("ready");
  });

  it("keeps the model's value when the board edits, and refuses a wrong kind", async () => {
    const review = await loadDocumentReview(board, documentId);
    const fixBy = review?.fields.find((x) => x.fieldKey === "defect.fix_by");
    expect(
      await reviewField(board, { fieldId: fixBy?.id ?? "", action: "edit", value: "soon" }),
    ).toEqual({
      ok: false,
      code: "invalid_value",
    });
    expect(
      await reviewField(board, { fieldId: fixBy?.id ?? "", action: "edit", value: "2027-02-28" }),
    ).toMatchObject({ ok: true });
    const after = (await loadDocumentReview(board, documentId))?.fields.find(
      (x) => x.fieldKey === "defect.fix_by",
    );
    expect(after).toMatchObject({
      value: "2027-02-28",
      originalValue: "2027-01-31",
      verification: "edited_by_board",
      reviewStatus: "confirmed",
    });
    const defect = (await listObligations(board)).find(
      (o) => o.document?.id === documentId && o.source === "defect_fix",
    );
    expect(defect?.dueOn).toBe("2027-02-28");
  });

  it("drops the deadline when its key field is rejected", async () => {
    const review = await loadDocumentReview(board, documentId);
    const description = review?.fields.find((x) => x.fieldKey === "defect.description");
    await reviewField(board, { fieldId: description?.id ?? "", action: "reject" });
    const sources = (await listObligations(board))
      .filter((o) => o.document?.id === documentId)
      .map((o) => o.source);
    expect(sources).toEqual(["inspection_due"]);
    expect(
      (await listInspections(board)).find((i) => i.documentId === documentId)?.defectsCount,
    ).toBe(0);
  });

  it("gives nothing to an owner or another building's board", async () => {
    // Layer 2 alone (the guard would stop the owner first): RLS hides every field.
    const asOwner = await loadDocumentReview(owner as BoardViewer, documentId);
    expect(asOwner?.fields).toEqual([]);
    const other = { ...board, userId: w.users.otherBoard } as BoardViewer;
    const fieldId = (await loadDocumentReview(board, documentId))?.fields[0]?.id ?? "";
    expect(await reviewField(other, { fieldId, action: "reject" })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("a refused extraction (04-screens § 8 partial)", () => {
  it("finishes with a note, reaches review with no fields, and can be retried", async () => {
    const uploaded = await upload(REPORT);
    const outcomes = await drain(uploaded.message, depsWith(scripted({ refuse: true })));
    expect(outcomes.slice(-2)).toEqual(["extract:done", "derive:done"]);
    const review = await loadDocumentReview(board, uploaded.documentId);
    expect(review).toMatchObject({ extractionNote: "extract_refusal", fields: [] });

    const runId = randomUUID();
    const retry = await retryExtraction(board, uploaded.documentId, runId);
    expect(retry).toMatchObject({ ok: true, contentVersion: 1, uploaderId: board.userId });
    const again = await drain(
      { ...uploaded.message, step: "extract", runId, requestId: randomUUID() },
      depsWith(scripted()),
    );
    expect(again).toEqual(["extract:done", "recheck:done", "derive:done"]);
    expect((await loadDocumentReview(board, uploaded.documentId))?.fields.length).toBe(7);
    expect(await retryExtraction(board, uploaded.documentId, randomUUID())).toEqual({
      ok: false,
      code: "not_retryable",
    });
  });
});

describe("supersession (US-08)", () => {
  it("links the old resolution and flags its chunks for answers", async () => {
    const insert = async (meetingDate: string, entity: string, page: number) => {
      const [row] = await ownerQuery<{ id: string }>(
        `insert into resolutions (building_id, document_id, visibility, published, entity_key,
           meeting_date, number, title, text, outcome, topic, source_page, char_start, char_end,
           review_status)
         values ($1, $2, 'owners', true, $3, $4, '4', 'Psi', 'canary text', 'adopted', 'pets',
                 $5, 0, 17, 'confirmed') returning id`,
        [w.buildingA, w.documents.owners, entity, meetingDate, page],
      );
      return row?.id ?? "";
    };
    const old = await insert("2016-05-01", "resolution:s-old", 1);
    const current = await insert("2021-06-14", "resolution:s-new", 9);

    const review = await loadDocumentReview(board, w.documents.owners);
    const proposal = review?.supersession.find((p) => p.resolutionId === current);
    expect(proposal?.candidates.map((c) => c.id)).toContain(old);

    expect(await decideSupersession(board, { resolutionId: current, supersedesId: old })).toEqual({
      ok: true,
    });
    const [link] = await ownerQuery<{ superseded_by_id: string }>(
      "select superseded_by_id from resolutions where id = $1",
      [old],
    );
    expect(link?.superseded_by_id).toBe(current);
    const [chunk] = await ownerQuery<{ superseded: boolean }>(
      "select superseded from chunks where id = $1",
      [w.chunks.owners],
    );
    expect(chunk?.superseded).toBe(true);
    // Asked once: answered proposals do not come back.
    const again = await loadDocumentReview(board, w.documents.owners);
    expect(again?.supersession.find((p) => p.resolutionId === current)).toBeUndefined();
  });
});

describe("a newer inspection of the same equipment (design review M8 m-21)", () => {
  // Two gas reports of the building: confirming the newer one closes the
  // older report's "next inspection" deadline instead of leaving it overdue
  // beside the new date; another equipment's deadline stays open.
  async function inspectionReport(equipment: string, performedOn: string, nextDueOn: string) {
    const documentId = randomUUID();
    await ownerQuery(
      `insert into documents (id, building_id, title, doc_type, visibility, published, status,
         file_key, file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
       values ($1, $2, $3, 'inspection_report', 'owners', false, 'review', $4, $5,
               'application/pdf', 1000, 1, $6)`,
      [
        documentId,
        w.buildingA,
        `Revize ${equipment} ${performedOn}`,
        `b/${w.buildingA}/d/${documentId}/v1.pdf`,
        randomHex(),
        w.users.board,
      ],
    );
    const fields: [string, string][] = [
      ["inspection.equipment", JSON.stringify(equipment)],
      ["inspection.performed_on", JSON.stringify(performedOn)],
      ["inspection.next_due_on", JSON.stringify(nextDueOn)],
    ];
    for (const [ordinal, [fieldKey, value]] of fields.entries()) {
      await ownerQuery(
        `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
           field_key, value_json, quote, page_no, verification, verify_detail)
         values ($1, $2, 'inspection', 'inspection', $3, $4, $5::jsonb, 'q', 1,
                 'verified_exact', 'x')`,
        [documentId, w.buildingA, ordinal, fieldKey, value],
      );
    }
    return documentId;
  }

  const dueOf = async (documentId: string) => {
    const [row] = await ownerQuery<{ status: string }>(
      `select status::text from obligations
        where document_id = $1 and source = 'inspection_due'`,
      [documentId],
    );
    return row?.status;
  };

  it("closes the older report's deadline when the newer one is confirmed", async () => {
    const old = await inspectionReport("gas", "2025-11-18", "2026-11-18");
    const lift = await inspectionReport("lift", "2025-10-01", "2026-10-01");
    await confirmVerified(board, old);
    await confirmVerified(board, lift);
    expect(await dueOf(old)).toBe("open");

    const newer = await inspectionReport("gas", "2026-11-12", "2029-11-12");
    await confirmVerified(board, newer);
    expect(await dueOf(old)).toBe("done");
    expect(await dueOf(newer)).toBe("open");
    expect(await dueOf(lift)).toBe("open");
  });

  it("never closes a newer report's deadline when an older one is confirmed later", async () => {
    const newer = await inspectionReport("electrical", "2026-05-01", "2031-05-01");
    await confirmVerified(board, newer);
    const older = await inspectionReport("electrical", "2021-05-01", "2026-05-01");
    await confirmVerified(board, older);
    expect(await dueOf(newer)).toBe("open");
  });
});

// QA matrix — resolutions, contracts, inspections, extracted fields and the
// review queue (docs/qa § Registers, § Review): who reads which rows; the
// resolutions log's topic / year / since / "Zobrazit nahrazená" filters and
// order; contracts by nearest notice date; the review queue and its badge;
// review actions and supersession by actor.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer } from "@/server/auth/guards";
import {
  getResolution,
  listContracts,
  listInspections,
  listResolutions,
  loadHomeSummary,
} from "@/server/dal/registers";
import {
  decideSupersession,
  listReviewQueue,
  loadDocumentReview,
  markReviewed,
  reviewField,
} from "@/server/dal/review";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  forgedBoard,
  insertDocument,
  owner,
  viewerOf,
  type QaBuilding,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

interface ResolutionRow {
  documentId: string;
  meetingDate: string | null;
  number: string;
  topic?: string;
  review?: "pending" | "confirmed";
}

async function insertResolution(b: QaBuilding, r: ResolutionRow): Promise<string> {
  const [row] = await owner<{ id: string }>(
    `insert into resolutions (building_id, document_id, visibility, published, entity_key,
       meeting_date, number, title, text, outcome, topic, review_status)
     values ($1, $2, 'board', false, $3, $4::date, $5, $6, 'Shromáždění schvaluje …', 'adopted',
             $7::rule_topic, $8::review_status)
     returning id::text`,
    [
      b.id,
      r.documentId,
      `resolution:${randomUUID().slice(0, 8)}`,
      r.meetingDate,
      r.number,
      `Usnesení ${r.number}`,
      r.topic ?? "pets",
      r.review ?? "confirmed",
    ],
  );
  return row?.id as string;
}

// ─── resolutions ───────────────────────────────────────────────────────────

describe("resolutions log: read by actor, filters, order", () => {
  let b: QaBuilding;
  const r: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    const minutes2025 = await insertDocument(b, {
      title: "Zápis 2025",
      docType: "assembly_minutes",
    });
    const minutes2021 = await insertDocument(b, {
      title: "Zápis 2021",
      docType: "assembly_minutes",
    });
    const boardOnly = await insertDocument(b, {
      title: "Zápis výboru",
      visibility: "board",
      published: false,
    });
    const unpublished = await insertDocument(b, { title: "Nezveřejněný zápis", published: false });
    r.n2 = await insertResolution(b, {
      documentId: minutes2025,
      meetingDate: "2025-05-18",
      number: "2",
    });
    r.n10 = await insertResolution(b, {
      documentId: minutes2025,
      meetingDate: "2025-05-18",
      number: "10",
    });
    r.n1 = await insertResolution(b, {
      documentId: minutes2025,
      meetingDate: "2025-05-18",
      number: "1",
      topic: "noise_and_quiet_hours",
    });
    r.pending = await insertResolution(b, {
      documentId: minutes2025,
      meetingDate: "2025-05-18",
      number: "3",
      review: "pending",
    });
    r.old = await insertResolution(b, {
      documentId: minutes2021,
      meetingDate: "2021-04-20",
      number: "4",
    });
    r.undated = await insertResolution(b, {
      documentId: minutes2021,
      meetingDate: null,
      number: "9",
    });
    r.boardOnly = await insertResolution(b, {
      documentId: boardOnly,
      meetingDate: "2024-01-01",
      number: "1",
    });
    r.unpublished = await insertResolution(b, {
      documentId: unpublished,
      meetingDate: "2024-02-01",
      number: "1",
    });
    await owner("update resolutions set superseded_by_id = $1 where id = $2", [r.n2, r.old]);
  });
  const list = async (
    persona: "board" | "owner",
    filters: Parameters<typeof listResolutions>[1] = {},
  ) => (await listResolutions(viewerOf(b, persona), filters)).map((x) => x.id);

  it("owners read confirmed rows of documents they may see; the board every row", async () => {
    expect(new Set(await list("owner"))).toEqual(new Set([r.n1, r.n2, r.n10, r.undated]));
    expect(new Set(await list("board"))).toEqual(
      new Set([r.n1, r.n2, r.n10, r.pending, r.undated, r.boardOnly, r.unpublished]),
    );
    expect(await listResolutions(forgedBoard(b), {})).toEqual([]);
    expect(await getResolution(viewerOf(b, "owner"), r.boardOnly as string)).toBeNull();
    expect(await getResolution(viewerOf(b, "owner"), r.pending as string)).toBeNull();
  });

  it("newest meeting first, numbers in natural order, undated meetings last", async () => {
    expect(await list("owner")).toEqual([r.n1, r.n2, r.n10, r.undated]);
  });

  it("topic, year and since", async () => {
    expect(await list("owner", { topic: "noise_and_quiet_hours" })).toEqual([r.n1]);
    expect(await list("board", { year: 2021, showSuperseded: true })).toEqual([r.old]);
    expect(await list("board", { since: "2025-01-01" })).toEqual([r.n1, r.n2, r.pending, r.n10]);
    expect(await list("board", { year: 2019 })).toEqual([]);
  });

  it("superseded resolutions only with 'Zobrazit nahrazená', linked to the newer one", async () => {
    expect(await list("owner")).not.toContain(r.old);
    const shown = await listResolutions(viewerOf(b, "owner"), { showSuperseded: true });
    expect(shown.find((x) => x.id === r.old)?.supersededBy?.id).toBe(r.n2);
    const detail = await getResolution(viewerOf(b, "owner"), r.n2 as string);
    expect(detail?.supersedes.map((s) => s.id)).toEqual([r.old]);
  });

  it("the home's latest decisions are confirmed ones only", async () => {
    const home = await loadHomeSummary(viewerOf(b, "board"), "2026-12-17");
    expect(home.latestResolutions.map((x) => x.reviewStatus)).toEqual([
      "confirmed",
      "confirmed",
      "confirmed",
    ]);
  });
});

describe("QA-08 undated resolutions can supersede each other", () => {
  // decideSupersession requires the old resolution to be older only when the
  // new one has a meeting date. Two undated resolutions of one topic can
  // therefore replace each other: both drop out of the log (a cycle), and
  // the self case hits the database's resolutions_not_self_chk as an
  // unhandled error instead of the typed not_found.
  let b: QaBuilding;
  let a: string;
  let c: string;
  beforeAll(async () => {
    b = await createQaBuilding();
    const doc = await insertDocument(b, { title: "Zápis bez data" });
    a = await insertResolution(b, { documentId: doc, meetingDate: null, number: "5" });
    c = await insertResolution(b, { documentId: doc, meetingDate: null, number: "6" });
  });

  it("supersedesId = resolutionId answers not_found (no unhandled error)", async () => {
    await expect(
      decideSupersession(boardOf(b), { resolutionId: a, supersedesId: a }),
    ).resolves.toEqual({ ok: false, code: "not_found" });
  });

  it("a resolution cannot replace the one that replaced it", async () => {
    expect(await decideSupersession(boardOf(b), { resolutionId: a, supersedesId: c })).toEqual({
      ok: true,
    });
    expect(await decideSupersession(boardOf(b), { resolutionId: c, supersedesId: a })).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  it("one of the two stays in force in the log", async () => {
    const shown = (await listResolutions(viewerOf(b, "owner"), {})).map((x) => x.id);
    expect(shown).toEqual([a]);
  });
});

// ─── contracts and inspections ─────────────────────────────────────────────

describe("contracts (board only) and inspections", () => {
  let b: QaBuilding;
  const c: Record<string, string> = {};
  let inspection: { confirmed: string; pending: string };
  beforeAll(async () => {
    b = await createQaBuilding();
    const doc = await insertDocument(b, {
      title: "Smlouvy",
      visibility: "board",
      published: false,
    });
    const doc2 = await insertDocument(b, {
      title: "Smlouvy 2",
      visibility: "board",
      published: false,
    });
    const doc3 = await insertDocument(b, {
      title: "Smlouvy 3",
      visibility: "board",
      published: false,
    });
    const add = async (documentId: string, name: string, notice: string | null) => {
      const [row] = await owner<{ id: string }>(
        `insert into contracts (building_id, document_id, entity_key, counterparty_name, next_notice_on)
         values ($1, $2, 'contract', $3, $4::date) returning id::text`,
        [b.id, documentId, name, notice],
      );
      return row?.id as string;
    };
    c.none = await add(doc, "Úklid Šimek s.r.o.", null);
    c.late = await add(doc2, "ELEVA servis s.r.o.", "2027-09-30");
    c.soon = await add(doc3, "Asanace a.s.", "2027-01-31");
    const reports = await insertDocument(b, { title: "Revize" });
    const add2 = async (equipment: string, performed: string, review: string) => {
      const [row] = await owner<{ id: string }>(
        `insert into inspections (building_id, document_id, visibility, published, entity_key,
           equipment, performed_on, result, review_status)
         values ($1, $2, 'board', false, $3, $4::equipment, $5::date, 'pass', $6::review_status)
         returning id::text`,
        [b.id, reports, `inspection:${equipment}`, equipment, performed, review],
      );
      return row?.id as string;
    };
    inspection = {
      confirmed: await add2("gas", "2025-11-18", "confirmed"),
      pending: await add2("lift", "2025-12-01", "pending"),
    };
  });

  it("nearest notice date first, undated last", async () => {
    expect((await listContracts(boardOf(b))).map((x) => x.id)).toEqual([c.soon, c.late, c.none]);
  });

  it("owners and other buildings read no contracts (RLS)", async () => {
    expect(await listContracts(viewerOf(b, "owner") as BoardViewer)).toEqual([]);
    expect(await listContracts(forgedBoard(b))).toEqual([]);
  });

  it("inspections: owners only confirmed ones from published documents; latest first", async () => {
    expect((await listInspections(viewerOf(b, "owner"))).map((x) => x.id)).toEqual([
      inspection.confirmed,
    ]);
    expect((await listInspections(viewerOf(b, "board"))).map((x) => x.id)).toEqual([
      inspection.pending,
      inspection.confirmed,
    ]);
  });
});

// ─── review queue ──────────────────────────────────────────────────────────

describe("review queue and its badge", () => {
  let b: QaBuilding;
  const q: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    q.first = await insertDocument(b, {
      title: "Starší ke kontrole",
      status: "review",
      published: false,
      createdAt: "2026-01-01T00:00:00Z",
    });
    q.second = await insertDocument(b, {
      title: "Novější ke kontrole",
      status: "review",
      published: false,
      createdAt: "2026-02-01T00:00:00Z",
    });
    q.ready = await insertDocument(b, { title: "Hotový" });
    q.failed = await insertDocument(b, { title: "Selhal", status: "failed", published: false });
    await owner(
      `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
         field_key, value_json, quote, page_no, verification, verify_detail)
       values ($1, $2, 'resolution', 'resolution:1', 0, 'resolution.number', '"1"', 'q', 1,
               'unverified', 'x')`,
      [q.second, b.id],
    );
  });

  it("documents in review, oldest first, with pending and unverified counts", async () => {
    const queue = await listReviewQueue(boardOf(b));
    expect(queue.map((x) => x.documentId)).toEqual([q.first, q.second]);
    expect(queue[1]).toMatchObject({ pending: 1, unverified: 1 });
  });

  it("the home badge equals the queue length", async () => {
    const home = await loadHomeSummary(viewerOf(b, "board"), "2026-12-17");
    expect(home.toReview).toBe((await listReviewQueue(boardOf(b))).length);
    expect((await loadHomeSummary(viewerOf(b, "owner"), "2026-12-17")).toReview).toBe(0);
  });

  it("owners and other buildings see no queue and cannot review", async () => {
    expect(await listReviewQueue(viewerOf(b, "owner") as BoardViewer)).toEqual([]);
    expect(await listReviewQueue(forgedBoard(b))).toEqual([]);
    expect(await loadDocumentReview(forgedBoard(b), q.second as string)).toBeNull();
    const [field] = await owner<{ id: string }>(
      "select id::text from extracted_fields where document_id = $1",
      [q.second],
    );
    for (const viewer of [viewerOf(b, "owner") as BoardViewer, forgedBoard(b)]) {
      expect(
        await reviewField(viewer, { fieldId: field?.id as string, action: "confirm" }),
      ).toEqual({
        ok: false,
        code: "not_found",
      });
    }
  });

  it("a document with pending fields cannot be marked reviewed; one without can", async () => {
    expect(await markReviewed(boardOf(b), q.second as string)).toEqual({ ok: false });
    expect(await markReviewed(boardOf(b), q.first as string)).toEqual({ ok: true });
    expect((await listReviewQueue(boardOf(b))).map((x) => x.documentId)).toEqual([q.second]);
  });

  it("rejecting the last pending field takes the document out of the queue", async () => {
    const [field] = await owner<{ id: string }>(
      "select id::text from extracted_fields where document_id = $1",
      [q.second],
    );
    expect(
      (await reviewField(boardOf(b), { fieldId: field?.id as string, action: "reject" })).ok,
    ).toBe(true);
    expect(await listReviewQueue(boardOf(b))).toEqual([]);
    expect((await loadHomeSummary(viewerOf(b, "board"), "2026-12-17")).toReview).toBe(0);
  });
});

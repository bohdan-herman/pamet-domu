// QA matrix — obligations / deadlines (docs/qa § Deadlines): create by hand,
// read by role, status (done / dismissed / reopen), assign, postpone; the
// list's filters (open only, due before, with dismissed), order and the
// building home's "Do 30 dní" section with its "a dalších N" count.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer } from "@/server/auth/guards";
import {
  assignObligation,
  createObligation,
  listObligations,
  loadHomeSummary,
  postponeObligation,
  setObligationStatus,
} from "@/server/dal/registers";
import { confirmVerified, reviewField } from "@/server/dal/review";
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

const TODAY = "2026-12-17";
const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function manual(
  b: QaBuilding,
  title: string,
  dueOn: string,
  visibility: "board" | "owners" = "owners",
): Promise<string> {
  return (await createObligation(boardOf(b), { title, dueOn, visibility })).id;
}

// ─── CRUD × actor ──────────────────────────────────────────────────────────

describe("deadlines: CRUD by actor", () => {
  let b: QaBuilding;
  let forOwners: string;
  let forBoard: string;
  beforeAll(async () => {
    b = await createQaBuilding();
    forOwners = await manual(b, "Kontrola komínů – přístup do bytu", addDays(TODAY, 7));
    forBoard = await manual(b, "Výpověď úklidu", addDays(TODAY, 20), "board");
  });

  it("the board creates; an owner or another building's board cannot", async () => {
    const asBoard = viewerOf(b, "owner") as BoardViewer;
    await expect(
      createObligation(asBoard, { title: "x", dueOn: TODAY, visibility: "owners" }),
    ).rejects.toThrow();
    await expect(
      createObligation(forgedBoard(b), { title: "x", dueOn: TODAY, visibility: "owners" }),
    ).rejects.toThrow();
  });

  it("owners read only deadlines marked for owners; another building reads none", async () => {
    const ownerIds = (await listObligations(viewerOf(b, "owner"))).map((o) => o.id);
    expect(ownerIds).toEqual([forOwners]);
    const boardIds = (await listObligations(viewerOf(b, "board"))).map((o) => o.id);
    expect(boardIds).toEqual([forOwners, forBoard]);
    expect(await listObligations(forgedBoard(b))).toEqual([]);
  });

  it("status: only the board; an owner's or a forged call changes nothing", async () => {
    const asBoard = viewerOf(b, "owner") as BoardViewer;
    expect(
      await setObligationStatus(asBoard, { obligationIds: [forOwners], status: "done" }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await setObligationStatus(forgedBoard(b), { obligationIds: [forOwners], status: "done" }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await setObligationStatus(boardOf(b), { obligationIds: [forOwners], status: "done" }),
    ).toEqual({ ok: true, changed: 1 });
    const [done] = await listObligations(viewerOf(b, "owner"));
    expect(done?.status).toBe("done");
    expect(done?.completedAt).not.toBeNull();
    await setObligationStatus(boardOf(b), { obligationIds: [forOwners], status: "open" });
    const [reopened] = await listObligations(viewerOf(b, "owner"));
    expect(reopened).toMatchObject({ status: "open", completedAt: null });
  });

  it("assign: an active board member or nobody; never an owner or a stranger", async () => {
    const assign = (assigneeId: string | null, viewer = boardOf(b)) =>
      assignObligation(viewer, { obligationId: forBoard, assigneeId });
    expect(await assign(b.users.board2)).toEqual({ ok: true });
    const [, row] = await listObligations(viewerOf(b, "board"));
    expect(row?.assignee).toEqual({ id: b.users.board2, name: "Petr Šimek" });
    expect(await assign(b.users.owner)).toEqual({ ok: false, code: "not_found" });
    expect(await assign(b.users.outsiderBoard)).toEqual({ ok: false, code: "not_found" });
    expect(await assign(b.users.board2, forgedBoard(b))).toEqual({ ok: false, code: "not_found" });
    expect(await assign(null)).toEqual({ ok: true });
  });

  it("an owner never gets the assignee's name", async () => {
    await assignObligation(boardOf(b), { obligationId: forOwners, assigneeId: b.users.board });
    const [row] = await listObligations(viewerOf(b, "owner"));
    expect(row?.assignee).toBeNull();
  });

  it("postpone reopens with the new date; only the board", async () => {
    await setObligationStatus(boardOf(b), { obligationIds: [forBoard], status: "done" });
    expect(
      await postponeObligation(boardOf(b), { obligationId: forBoard, dueOn: addDays(TODAY, 60) }),
    ).toEqual({ ok: true });
    const row = (await listObligations(viewerOf(b, "board"))).find((o) => o.id === forBoard);
    expect(row).toMatchObject({ status: "open", dueOn: addDays(TODAY, 60), completedAt: null });
    expect(
      await postponeObligation(forgedBoard(b), { obligationId: forBoard, dueOn: TODAY }),
    ).toEqual({ ok: false, code: "not_found" });
  });
});

// ─── filters and order ─────────────────────────────────────────────────────

describe("deadline list filters and order", () => {
  let b: QaBuilding;
  const o: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    o.overdue = await manual(b, "Revize hromosvodu", addDays(TODAY, -12));
    o.tieA = await manual(b, "Hasicí přístroje", addDays(TODAY, 12));
    o.tieB = await manual(b, "Hydranty", addDays(TODAY, 12));
    o.edge = await manual(b, "Komíny", addDays(TODAY, 30));
    o.later = await manual(b, "Plyn", addDays(TODAY, 31));
    o.done = await manual(b, "Výtah", addDays(TODAY, 1));
    o.dismissed = await manual(b, "Elektro", addDays(TODAY, 2));
    await setObligationStatus(boardOf(b), { obligationIds: [o.done as string], status: "done" });
    await setObligationStatus(boardOf(b), {
      obligationIds: [o.dismissed as string],
      status: "dismissed",
    });
  });
  const list = async (
    persona: "board" | "owner",
    options: Parameters<typeof listObligations>[1] = {},
  ) => (await listObligations(viewerOf(b, persona), options)).map((x) => x.id);

  it("default: open and done, never dismissed; due date ascending, id as tie-break", async () => {
    const ties = [o.tieA, o.tieB].sort() as string[];
    expect(await list("board")).toEqual([o.overdue, o.done, ...ties, o.edge, o.later]);
    expect(await list("owner")).toEqual(await list("board"));
  });

  it("dismissed only for the board, on request", async () => {
    expect(await list("board", { withDismissed: true })).toContain(o.dismissed);
    expect(await list("owner", { withDismissed: true })).not.toContain(o.dismissed);
  });

  it("open only, due on or before a day (inclusive), with a limit", async () => {
    const in30 = await list("board", { openOnly: true, dueBefore: addDays(TODAY, 30) });
    expect(in30).toContain(o.overdue);
    expect(in30).toContain(o.edge);
    expect(in30).not.toContain(o.later);
    expect(in30).not.toContain(o.done);
    expect(await list("board", { limit: 2 })).toEqual([o.overdue, o.done]);
  });
});

describe("QA-05 the home's 'a dalších N' undercounts beyond 15 deadlines", () => {
  // 04-screens § 3 edge: "200 open deadlines ('a dalších 186 – Všechny
  // termíny')". loadHomeSummary reads at most 15, so N never exceeds 7.
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
    for (let i = 0; i < 20; i++) await manual(b, `Termín ${i}`, addDays(TODAY, i));
  });

  it("20 deadlines in 30 days: 8 shown and 'a dalších 12'", async () => {
    const summary = await loadHomeSummary(viewerOf(b, "board"), TODAY);
    expect(summary.deadlines).toHaveLength(8);
    expect(summary.moreDeadlines).toBe(12);
  });
});

describe("QA-06 the audit trail records status changes that did not happen", () => {
  // setObligationStatus updates what RLS lets it, then writes one
  // obligation.status entry per requested id, also for an id of another
  // building that was not touched.
  let b: QaBuilding;
  let mine: string;
  let theirs: string;
  beforeAll(async () => {
    b = await createQaBuilding();
    mine = await manual(b, "Můj termín", TODAY);
    const other = await owner<{ id: string }>(
      `insert into obligations (building_id, source, title, due_on, visibility, review_status)
       values ($1, 'manual', 'Cizí termín', $2, 'board', 'confirmed') returning id::text`,
      [b.otherId, TODAY],
    );
    theirs = other[0]?.id as string;
  });

  it("the foreign obligation is untouched (RLS holds)", async () => {
    await setObligationStatus(boardOf(b), { obligationIds: [mine, theirs], status: "done" });
    const [row] = await owner<{ status: string }>(
      "select status::text from obligations where id = $1",
      [theirs],
    );
    expect(row?.status).toBe("open");
  });

  it("only the changed obligation is audited", async () => {
    const rows = await owner<{ target_id: string }>(
      "select target_id::text from audit_log where building_id = $1 and action = 'obligation.status'",
      [b.id],
    );
    expect(rows.map((r) => r.target_id)).toEqual([mine]);
  });

  it("counts only the rows that changed (the toast's number)", async () => {
    expect(
      await setObligationStatus(boardOf(b), { obligationIds: [mine, theirs], status: "done" }),
    ).toEqual({ ok: true, changed: 0 });
    expect(
      await setObligationStatus(boardOf(b), { obligationIds: [mine, theirs], status: "open" }),
    ).toEqual({ ok: true, changed: 1 });
  });
});

// ─── derived deadlines and the board's decisions ───────────────────────────

describe("QA-07 re-deriving a document's registers undoes a postponed deadline", () => {
  // syncDocumentRegisters keeps status / completedAt of an existing
  // obligation ("the board's decision") but rewrites due_on from the
  // fields: any later review action on the same document (another field
  // confirmed, edited, reset) moves a postponed deadline back.
  let b: QaBuilding;
  let documentId: string;
  const fields: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    documentId = await insertDocument(b, {
      title: "Revize plynu 2025",
      docType: "inspection_report",
      status: "review",
      published: false,
    });
    const rows: [string, string, string, string][] = [
      ["inspection.equipment", '"gas"', "verified_exact", "equipment"],
      ["inspection.performed_on", '"2025-11-18"', "verified_exact", "performed"],
      ["inspection.next_due_on", '"2026-11-18"', "verified_exact", "nextDue"],
      ["inspection.inspector_name", '"Ing. Petr Novák"', "unverified", "inspector"],
    ];
    for (const [i, [fieldKey, value, verification, name]] of rows.entries()) {
      const [row] = await owner<{ id: string }>(
        `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
           field_key, value_json, quote, page_no, verification, verify_detail)
         values ($1, $2, 'inspection', 'inspection', $3, $4, $5::jsonb, 'q', 1, $6, 'x')
         returning id::text`,
        [documentId, b.id, i, fieldKey, value, verification],
      );
      fields[name] = row?.id as string;
    }
  });

  const dueRow = async () =>
    (await listObligations(viewerOf(b, "board"))).find((o) => o.source === "inspection_due");

  it("the confirmed fields derive the inspection deadline", async () => {
    const result = await confirmVerified(boardOf(b), documentId);
    expect(result.ok).toBe(true);
    expect((await dueRow())?.dueOn).toBe("2026-11-18");
  });

  it("a postponed deadline keeps its new date after another field is confirmed", async () => {
    const due = await dueRow();
    await postponeObligation(boardOf(b), { obligationId: due?.id as string, dueOn: "2027-01-31" });
    expect((await dueRow())?.dueOn).toBe("2027-01-31");

    await reviewField(boardOf(b), { fieldId: fields.inspector as string, action: "confirm" });
    expect((await dueRow())?.dueOn).toBe("2027-01-31");
  });

  it("observed: the board's done status survives re-derivation", async () => {
    const due = await dueRow();
    await setObligationStatus(boardOf(b), { obligationIds: [due?.id as string], status: "done" });
    await reviewField(boardOf(b), { fieldId: fields.inspector as string, action: "reset" });
    expect((await dueRow())?.status).toBe("done");
  });

  it("observed: the assignee survives re-derivation", async () => {
    const due = await dueRow();
    await assignObligation(boardOf(b), {
      obligationId: due?.id as string,
      assigneeId: b.users.board,
    });
    await reviewField(boardOf(b), { fieldId: fields.inspector as string, action: "confirm" });
    expect((await dueRow())?.assignee?.id).toBe(b.users.board);
  });

  it("an id that is not a field of this building is not found", async () => {
    expect(await reviewField(boardOf(b), { fieldId: randomUUID(), action: "confirm" })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

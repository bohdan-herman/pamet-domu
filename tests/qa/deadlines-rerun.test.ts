// QA rerun — deadlines after the fix pass: the home's "a dalších N" counted
// in SQL (QA-05) per audience, and what "Odložit…" now keeps (QA-07,
// obligations.due_on_set_by_board) when the board later works on the
// document again.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listObligations, loadHomeSummary, postponeObligation } from "@/server/dal/registers";
import { confirmVerified, reviewField } from "@/server/dal/review";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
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

describe("rerun: the home's 'a dalších N' per audience (QA-05 fixed)", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
    const add = (dueOn: string, visibility: string, status: string, review: string) =>
      owner(
        `insert into obligations (building_id, source, title, due_on, visibility, status,
           review_status, completed_at)
         values ($1, 'manual', 'T', $2::date, $3::visibility, $4::obligation_status,
                 $5::review_status, case when $4 = 'done' then now() end)`,
        [b.id, dueOn, visibility, status, review],
      );
    for (let i = 0; i < 25; i++) await add(addDays(TODAY, i), "owners", "open", "confirmed");
    for (let i = 0; i < 2; i++) await add(addDays(TODAY, -5 - i), "owners", "open", "confirmed");
    for (let i = 0; i < 5; i++) await add(addDays(TODAY, i), "board", "open", "confirmed");
    for (let i = 0; i < 4; i++) await add(addDays(TODAY, i), "owners", "open", "pending");
    await add(addDays(TODAY, 30), "owners", "open", "confirmed"); // the last day still counts
    await add(addDays(TODAY, 31), "owners", "open", "confirmed");
    await add(addDays(TODAY, 3), "owners", "done", "confirmed");
    await add(addDays(TODAY, 3), "owners", "dismissed", "confirmed");
    await add(addDays(TODAY, 3), "owners", "open", "rejected");
  });

  it("the board: 8 shown, N = every open, unrejected deadline up to day 30 minus 8", async () => {
    // 25 + 2 overdue + 5 board-only + 4 pending + day 30 = 37
    const summary = await loadHomeSummary(viewerOf(b, "board"), TODAY);
    expect(summary.deadlines).toHaveLength(8);
    expect(summary.moreDeadlines).toBe(37 - 8);
    expect(summary.deadlines[0]?.dueOn).toBe(addDays(TODAY, -6));
  });

  it("an owner: only what RLS shows her (owners, confirmed)", async () => {
    // 25 + 2 overdue + day 30 = 28
    const summary = await loadHomeSummary(viewerOf(b, "owner"), TODAY);
    expect(summary.deadlines).toHaveLength(8);
    expect(summary.moreDeadlines).toBe(28 - 8);
    const all = await listObligations(viewerOf(b, "owner"), {
      openOnly: true,
      dueBefore: addDays(TODAY, 30),
    });
    expect(all).toHaveLength(28);
  });
});

describe("rerun: a postponed deadline and later work on its document (QA-07 fixed)", () => {
  let b: QaBuilding;
  const fields: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    const documentId = await insertDocument(b, {
      title: "Revize výtahu 2025",
      docType: "inspection_report",
      status: "review",
      published: false,
    });
    const rows: [string, string, string, string][] = [
      ["inspection.equipment", '"lift"', "verified_exact", "equipment"],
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
    await confirmVerified(boardOf(b), documentId);
  });

  const dueRow = async () =>
    (await listObligations(viewerOf(b, "board"))).find((o) => o.source === "inspection_due");

  it("survives confirm, reset and reject of other fields", async () => {
    const due = await dueRow();
    await postponeObligation(boardOf(b), { obligationId: due?.id as string, dueOn: "2027-02-28" });
    for (const action of ["confirm", "reset", "reject", "reset"] as const) {
      await reviewField(boardOf(b), { fieldId: fields.inspector as string, action });
      expect((await dueRow())?.dueOn).toBe("2027-02-28");
    }
  });

  it("observed: a later correction of the extracted date no longer reaches the deadline", async () => {
    // The board corrects "next inspection" in review after postponing; the
    // deadline keeps the postponed date (the flag never clears). Recorded
    // as a question for the spec, not a defect.
    await reviewField(boardOf(b), {
      fieldId: fields.nextDue as string,
      action: "edit",
      value: "2027-05-31",
    });
    expect((await dueRow())?.dueOn).toBe("2027-02-28");
  });
});

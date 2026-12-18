// QA rerun — demo copies' dates. The rerun found (QA-14) that the clone
// moved obligations.due_on, inspections' next_due_on and contracts'
// next_notice_on by the days since a story date (design review M-11,
// migration 20261217100200) but copied extracted_fields.value_json as is, so
// any review action in the copy re-derived the template's dates. The final
// fix pass removed the cause (design re-check N-1, migration
// 20261217300200): a copy keeps every date as its cited page states it, so a
// review action has nothing to undo. This file's expectations changed with
// that decision: the dates are the cited ones before and after the action.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer } from "@/server/auth/guards";
import { cloneDemoBuilding, deleteDemoCopy } from "@/server/dal/demo";
import { confirmVerified, reviewField } from "@/server/dal/review";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  insertDocument,
  owner,
  type QaBuilding,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));

let t: QaBuilding;
let copyId: string;
let copyBoard: BoardViewer;

beforeAll(async () => {
  t = await createQaBuilding();
  const documentId = await insertDocument(t, {
    title: "Revize plynu 2025",
    docType: "inspection_report",
    status: "review",
    published: false,
  });
  const rows: [string, string, string][] = [
    ["inspection.equipment", '"gas"', "verified_exact"],
    ["inspection.performed_on", '"2025-11-18"', "verified_exact"],
    ["inspection.next_due_on", '"2026-11-18"', "verified_exact"],
    ["inspection.inspector_name", '"Ing. Petr Novák"', "unverified"],
  ];
  for (const [i, [fieldKey, value, verification]] of rows.entries()) {
    await owner(
      `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
         field_key, value_json, quote, page_no, verification, verify_detail)
       values ($1, $2, 'inspection', 'inspection', $3, $4, $5::jsonb, 'q', 1, $6, 'x')`,
      [documentId, t.id, i, fieldKey, value, verification],
    );
  }
  // The template's board confirms what the verifier confirmed; the inspector
  // stays pending, so the report waits in "Ke kontrole" like the seed's.
  expect((await confirmVerified(boardOf(t), documentId)).ok).toBe(true);

  // This QA database's only template (the index allows one).
  await owner("update buildings set is_demo_template = false where is_demo_template");
  await owner("update buildings set is_demo_template = true where id = $1", [t.id]);

  const personas = (["board", "board2", "owner", "owner2"] as const).map((persona) => ({
    persona,
    from: t.users[persona],
    to: randomUUID(),
  }));
  for (const p of personas) {
    await owner("insert into auth_users (id, name, email) values ($1, $2, $3)", [
      p.to,
      `Persona ${p.persona}`,
      `${p.to}@demo.invalid`,
    ]);
  }
  const cloned = await cloneDemoBuilding({
    templateId: t.id,
    map: personas.map(({ from, to }) => ({ from, to })),
    personas: [{ key: "marek", userId: personas[0]?.to as string }],
    ttlHours: 24,
    maxActiveCopies: 1000,
  });
  if (!cloned.ok) throw new Error(cloned.code);
  copyId = cloned.buildingId;
  const boardUser = personas[0]?.to as string;
  const [membership] = await owner<{ id: string }>(
    "select id::text from memberships where building_id = $1 and user_id = $2",
    [copyId, boardUser],
  );
  copyBoard = {
    userId: boardUser,
    email: `${boardUser}@demo.invalid`,
    name: "Persona board",
    buildingId: copyId,
    membershipId: membership?.id as string,
    role: "board",
    unitIds: [],
    building: { id: copyId, name: "QA dům", city: null, unitCount: 2, viewerBuildingCount: 1 },
    demo: null,
  } as BoardViewer;
});

afterAll(async () => {
  await owner("update buildings set is_demo_template = false where id = $1", [t.id]);
  if (copyId) {
    await owner(
      "update demo_copies set expires_at = now() - interval '1 minute' where building_id = $1",
      [copyId],
    );
    await deleteDemoCopy(copyId);
  }
  await disconnect();
});

const copyDates = async () => {
  const [row] = await owner<{ due: string; next: string }>(
    `select (select due_on::text from obligations
              where building_id = $1 and source = 'inspection_due') as due,
            (select next_due_on::text from inspections where building_id = $1) as next`,
    [copyId],
  );
  return row;
};

describe("QA-14 a review action in a demo copy keeps the cited dates", () => {
  it("the clone keeps the derived dates as the cited page states them", async () => {
    expect(await copyDates()).toEqual({ due: "2026-11-18", next: "2026-11-18" });
  });

  it("confirming the pending field in the copy keeps them", async () => {
    const [field] = await owner<{ id: string }>(
      `select id::text from extracted_fields
        where building_id = $1 and field_key = 'inspection.inspector_name'`,
      [copyId],
    );
    expect(
      await reviewField(copyBoard, { fieldId: field?.id as string, action: "confirm" }),
    ).toEqual(expect.objectContaining({ ok: true }));
    expect(await copyDates()).toEqual({ due: "2026-11-18", next: "2026-11-18" });
  });
});

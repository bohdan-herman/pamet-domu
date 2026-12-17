// QA rerun — supersession after the QA-08 fix (only a resolution in force
// replaces another; a trigger refuses cycles). "Ano, nahrazuje" links the
// old resolution to the new one AND marks the old one's chunks superseded,
// so answers label and down-weight them (ADR 0009). The link is undone when
// the new resolution stops existing (re-derivation deletes it after the
// board rejects one of its key fields; superseded_by_id is ON DELETE SET
// NULL), but nothing clears the chunks' flag.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listResolutions } from "@/server/dal/registers";
import { confirmVerified, decideSupersession, reviewField } from "@/server/dal/review";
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

let b: QaBuilding;
let oldDocument: string;
let oldId: string;
let newId: string;
const fields: Record<string, string> = {};

beforeAll(async () => {
  b = await createQaBuilding();
  const oldText = "Psi se v domě venčí jen na vodítku.";
  oldDocument = await insertDocument(b, {
    title: "Zápis 2020",
    docType: "assembly_minutes",
    text: oldText,
  });
  const [old] = await owner<{ id: string }>(
    `insert into resolutions (building_id, document_id, visibility, published, entity_key,
       meeting_date, number, title, text, outcome, topic, review_status, source_page,
       char_start, char_end)
     values ($1, $2, 'owners', true, 'resolution:3', '2020-05-01', '3', 'Psi', $3, 'adopted',
             'pets'::rule_topic, 'confirmed'::review_status, 1, 0, $4)
     returning id::text`,
    [b.id, oldDocument, oldText, oldText.length],
  );
  oldId = old?.id as string;

  const newDocument = await insertDocument(b, {
    title: "Zápis 2026",
    docType: "assembly_minutes",
    status: "review",
    published: false,
    text: "Psi smějí do dvora bez vodítka.",
  });
  const rows: [string, string, string, string, string][] = [
    ["document", "meeting", "meeting.date", '"2026-05-01"', "date"],
    ["resolution", "resolution:1", "resolution.number", '"1"', "number"],
    ["resolution", "resolution:1", "resolution.text", '"Psi smějí do dvora bez vodítka."', "text"],
    ["resolution", "resolution:1", "resolution.topic", '"pets"', "topic"],
  ];
  for (const [i, [type, key, fieldKey, value, name]] of rows.entries()) {
    const [row] = await owner<{ id: string }>(
      `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
         field_key, value_json, quote, page_no, char_start, char_end, verification, verify_detail)
       values ($1, $2, $3::entity_type, $4, $5, $6, $7::jsonb, 'q', 1, 0, 10, 'verified_exact', 'x')
       returning id::text`,
      [newDocument, b.id, type, key, i, fieldKey, value],
    );
    fields[name] = row?.id as string;
  }
  expect((await confirmVerified(boardOf(b), newDocument)).ok).toBe(true);
  const [created] = await owner<{ id: string }>(
    "select id::text from resolutions where document_id = $1",
    [newDocument],
  );
  newId = created?.id as string;
});

const oldChunksSuperseded = async () =>
  (
    await owner<{ superseded: boolean }>(
      "select bool_and(superseded) as superseded from chunks where document_id = $1",
      [oldDocument],
    )
  )[0]?.superseded;

const inForce = async () =>
  (await listResolutions(viewerOf(b, "board"), {})).map((r) => [r.id, r.supersededBy?.id ?? null]);

describe("QA-16 a resolution back in force keeps its chunks marked superseded", () => {
  it("'Ano, nahrazuje' links the two and marks the old text superseded", async () => {
    expect(
      await decideSupersession(boardOf(b), { resolutionId: newId, supersedesId: oldId }),
    ).toEqual({ ok: true });
    expect(await oldChunksSuperseded()).toBe(true);
    expect(await inForce()).toEqual([[newId, null]]);
  });

  it("rejecting the new resolution's text puts the old one back in force, in the log and in answers", async () => {
    await reviewField(boardOf(b), { fieldId: fields.text as string, action: "reject" });
    // The log: the old resolution is in force again (the link was set null).
    expect(await inForce()).toEqual([[oldId, null]]);
    // Retrieval: its chunks must no longer be labelled superseded.
    expect(await oldChunksSuperseded()).toBe(false);
  });
});

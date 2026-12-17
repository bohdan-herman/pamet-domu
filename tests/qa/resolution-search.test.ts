// QA GAP-1 — the resolutions log's search: every word must appear in the
// number, title or text, case-insensitive, and RLS still decides the rows.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listResolutions } from "@/server/dal/registers";
import { disconnect } from "../support/rls-module";
import {
  createQaBuilding,
  insertDocument,
  owner,
  viewerOf,
  type QaBuilding,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

async function insertResolution(
  b: QaBuilding,
  documentId: string,
  number: string,
  title: string,
  text: string,
): Promise<string> {
  const [row] = await owner<{ id: string }>(
    `insert into resolutions (building_id, document_id, visibility, published, entity_key,
       meeting_date, number, title, text, outcome, topic, review_status)
     values ($1, $2, 'board', false, $3, '2025-05-18'::date, $4, $5, $6, 'adopted',
             'other'::rule_topic, 'confirmed'::review_status)
     returning id::text`,
    [b.id, documentId, `resolution:${randomUUID().slice(0, 8)}`, number, title, text],
  );
  return row?.id as string;
}

describe("resolutions log search (GAP-1)", () => {
  let b: QaBuilding;
  const r: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    const minutes = await insertDocument(b, { title: "Zápis 2025", docType: "assembly_minutes" });
    const boardMinutes = await insertDocument(b, {
      title: "Zápis výboru",
      visibility: "board",
      published: false,
    });
    r.ac = await insertResolution(
      b,
      minutes,
      "4",
      "Klimatizace na balkonech",
      "Shromáždění souhlasí s venkovními jednotkami klimatizace.",
    );
    r.bikes = await insertResolution(
      b,
      minutes,
      "12",
      "Kola ve sklepě",
      "Kola se ukládají jen v kolárně.",
    );
    r.secret = await insertResolution(
      b,
      boardMinutes,
      "7",
      "Klimatizace – stížnost",
      "Výbor projedná stížnost.",
    );
  });
  const search = async (persona: "board" | "owner", q: string) =>
    (await listResolutions(viewerOf(b, persona), { q })).map((x) => x.id);

  it("matches words in the title or text, ignoring case", async () => {
    expect(await search("owner", "KLIMATIZACE")).toEqual([r.ac]);
    expect(await search("owner", "kolárně")).toEqual([r.bikes]);
  });

  it("needs every word, and matches the resolution number", async () => {
    expect(await search("owner", "klimatizace kola")).toEqual([]);
    expect(await search("owner", "12")).toEqual([r.bikes]);
  });

  it("never finds what the viewer may not read", async () => {
    expect(new Set(await search("board", "klimatizace"))).toEqual(new Set([r.ac, r.secret]));
    expect(await search("owner", "stížnost")).toEqual([]);
  });
});

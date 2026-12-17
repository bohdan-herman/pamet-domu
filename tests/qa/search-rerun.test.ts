// QA rerun (docs/qa/crud-and-filters.md § Rerun) — the two search fields the
// fix pass changed or added: the drive (QA-01..03 fixed: folded title,
// full-text body, escaped wildcards) and the resolutions log (GAP-1, new).
// Czech input as people type it: without háčky / čárky, in capitals, a
// stray diacritic, part of a word, two words of a title, % and _ literally.
// Failing tests are named after the defect (QA-1n) they pin.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listDocuments } from "@/server/dal/documents";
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

let b: QaBuilding;
const d: Record<string, string> = {};
const r: Record<string, string> = {};

async function insertResolution(
  documentId: string,
  number: string,
  title: string,
  text: string,
): Promise<string> {
  const [row] = await owner<{ id: string }>(
    `insert into resolutions (building_id, document_id, visibility, published, entity_key,
       meeting_date, number, title, text, outcome, topic, review_status)
     values ($1, $2, 'owners', true, $3, '2025-05-18'::date, $4, $5, $6, 'adopted',
             'other'::rule_topic, 'confirmed'::review_status)
     returning id::text`,
    [b.id, documentId, `resolution:${randomUUID().slice(0, 8)}`, number, title, text],
  );
  return row?.id as string;
}

beforeAll(async () => {
  b = await createQaBuilding();
  d.lift = await insertDocument(b, {
    title: "Revize výtahu 2025",
    text: "Výtah č. 1 je provozuschopný.",
  });
  d.contract = await insertDocument(b, {
    title: "Smlouva o servisu VÝTAHU",
    text: "Čl. 1 Předmět plnění.",
  });
  d.proxy = await insertDocument(b, {
    title: "Plná moc – Petr Šimek",
    text: "Zmocnitel uděluje plnou moc.",
  });
  // An upload that never got text (failed scan): only its title is searchable.
  d.scan = await insertDocument(b, {
    title: "Revize elektroinstalace sklepů",
    status: "failed",
    published: false,
  });
  d.percent = await insertDocument(b, {
    title: "Pojistka 100% krytí",
    text: "Pojistná částka.",
  });
  d.backslash = await insertDocument(b, { title: "Sken C:\\dokumenty", text: "Bez textu." });

  const minutes = await insertDocument(b, { title: "Zápis 2025", docType: "assembly_minutes" });
  r.bikes = await insertResolution(minutes, "12", "Kola ve sklepě", "Kola se ukládají v kolárně.");
  r.ac = await insertResolution(
    minutes,
    "4",
    "Klimatizace na balkonech",
    "Shromáždění souhlasí s venkovními jednotkami klimatizace.",
  );
  r.fund = await insertResolution(
    minutes,
    "5",
    "Příspěvek do fondu oprav",
    "Příspěvek se zvyšuje na 25 Kč/m².",
  );
});

const board = () => viewerOf(b, "board");
const set = (...keys: string[]) => new Set(keys.map((k) => d[k]));
const drive = async (q: string) =>
  new Set((await listDocuments(board(), { q }, null)).items.map((x) => x.id));
const resolutions = async (q: string) =>
  new Set((await listResolutions(viewerOf(b, "owner"), { q })).map((x) => x.id));
const rset = (...keys: string[]) => new Set(keys.map((k) => r[k]));

// ─── drive: QA-01..03 rechecked with more Czech input ──────────────────────

describe("rerun: drive search folds Czech diacritics and case (QA-01 fixed)", () => {
  it.each([
    ["vytah", ["lift", "contract"]],
    ["VYTAH", ["lift", "contract"]],
    ["Výtahu", ["lift", "contract"]],
    ["vyt", ["lift", "contract"]],
    ["simek", ["proxy"]],
    ["ŠIMEK", ["proxy"]],
    ["revíze", ["lift", "scan"]],
    ["sklepu", ["scan"]],
  ])("%s", async (q, keys) => {
    expect(await drive(q)).toEqual(set(...keys));
  });

  it("folds in the text too: 'provozuschopny' and 'PROVOZUSCH' find the lift report", async () => {
    expect(await drive("provozuschopny")).toEqual(set("lift"));
    expect(await drive("PROVOZUSCH")).toEqual(set("lift"));
  });
});

describe("rerun: drive search takes %, _ and \\ literally (QA-03 fixed)", () => {
  it.each([
    ["%", ["percent"]],
    ["100%", ["percent"]],
    ["_", []],
    ["\\", ["backslash"]],
    ["c:\\dok", ["backslash"]],
  ])("%s", async (q, keys) => {
    expect(await drive(q)).toEqual(set(...keys));
  });
});

describe("QA-12 drive title search is an exact phrase", () => {
  // The title side is `unaccent(title) like '%<whole input>%'`; only the
  // text side splits words. Two words of a title in another order, or not
  // adjacent, find the document only if its text also holds both words, so
  // a document without text (failed scan, upload in progress, scan awaiting
  // transcription) or with a short text is missed. The resolutions log,
  // added in the same fix pass, requires every word in any order.
  it("'smlouva vytahu' finds 'Smlouva o servisu VÝTAHU'", async () => {
    expect(await drive("smlouva vytahu")).toEqual(set("contract"));
  });

  it("'sklepu revize' finds the failed scan 'Revize elektroinstalace sklepů'", async () => {
    expect(await drive("sklepu revize")).toEqual(set("scan"));
  });
});

// ─── resolutions log (GAP-1, new in the fix pass) ──────────────────────────

describe("rerun: resolutions search basics", () => {
  it("case-insensitive, every word in any order, number matched", async () => {
    expect(await resolutions("KLIMATIZACE")).toEqual(rset("ac"));
    expect(await resolutions("balkonech klimatizace")).toEqual(rset("ac"));
    expect(await resolutions("12")).toEqual(rset("bikes"));
  });
});

describe("QA-10 resolutions search is diacritic-sensitive", () => {
  // listResolutions uses Prisma `contains` (ILIKE): case folds, diacritics do
  // not. ResolutionSearch's own comment says "diacritics and case ignored",
  // and the drive search (QA-01) was fixed to fold them in the same pass.
  it("'kolarne' finds 'v kolárně'", async () => {
    expect(await resolutions("kolarne")).toEqual(rset("bikes"));
  });

  it("'sklepe' finds 'Kola ve sklepě'", async () => {
    expect(await resolutions("sklepe")).toEqual(rset("bikes"));
  });

  it("'prispevek fondu' finds 'Příspěvek do fondu oprav'", async () => {
    expect(await resolutions("prispevek fondu")).toEqual(rset("fund"));
  });
});

describe("QA-11 resolutions search treats % and _ as LIKE wildcards", () => {
  // Same as QA-03 in the drive: `contains` does not escape them. No leak
  // (RLS still filters), but '%' lists every resolution.
  it("'%' finds no resolution (none contains a percent sign)", async () => {
    expect(await resolutions("%")).toEqual(new Set());
  });

  it("'k_la' finds nothing ('_' is not any character)", async () => {
    expect(await resolutions("k_la")).toEqual(new Set());
  });
});

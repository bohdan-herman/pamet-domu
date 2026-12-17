// QA matrix — documents (docs/qa/crud-and-filters.md § Documents): who may
// create, read and change a document; the drive's filters, search (Czech
// diacritics, case, partial words, LIKE wildcards), keyset pages and counts
// for the board and an owner. Failing tests are named after the defect
// (QA-nn) they pin.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MemberViewer } from "@/server/auth/guards";
import { driveFilters } from "@/features/documents/filters";
import { DriveSearch } from "@/features/documents/schemas";
import {
  createUpload,
  decodeCursor,
  getDocumentDetail,
  getDocumentFile,
  listDocuments,
  loadDrive,
  setPublished,
  setVisibility,
  type DriveFilters,
} from "@/server/dal/documents";
import { disconnect } from "../support/rls-module";
import { randomHex } from "../support/world";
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

let b: QaBuilding;
const d: Record<string, string> = {};

beforeAll(async () => {
  b = await createQaBuilding();
  d.liftInspection = await insertDocument(b, {
    title: "Revize výtahu 2025",
    docType: "inspection_report",
    documentDate: "2025-03-01",
  });
  d.liftContract = await insertDocument(b, {
    title: "Smlouva o servisu VÝTAHU",
    docType: "contract",
    documentDate: "2024-05-01",
  });
  d.boardMinutes = await insertDocument(b, {
    title: "Zápis ze schůze výboru",
    docType: "board_minutes",
    visibility: "board",
    published: false,
    documentDate: "2025-06-01",
  });
  d.letter12 = await insertDocument(b, {
    title: "Dopis vlastníkovi jednotky 12",
    docType: "letter",
    visibility: "unit",
    unit: "u12",
    documentDate: "2025-01-10",
  });
  d.letter7 = await insertDocument(b, {
    title: "Dopis vlastníkovi jednotky 7",
    docType: "letter",
    visibility: "unit",
    unit: "u7",
    documentDate: "2025-01-11",
  });
  d.bylawsInReview = await insertDocument(b, {
    title: "Stanovy SVJ",
    docType: "bylaws",
    status: "review",
    published: false,
  });
  d.insurance = await insertDocument(b, {
    title: "Pojistka 100% krytí",
    docType: "insurance_policy",
  });
  d.proxy = await insertDocument(b, { title: "Plná moc – Petr Šimek", docType: "letter" });
  d.gas = await insertDocument(b, {
    title: "Revize plynu",
    docType: "inspection_report",
    documentDate: "2025-11-18",
    text: "Plynový kotel ve sklepě je schopen bezpečného provozu.",
  });
  d.failedScan = await insertDocument(b, {
    title: "sken_smlouva_2019",
    status: "failed",
    published: false,
  });
});

const board = () => boardOf(b);
const ownerOf12 = () => viewerOf(b, "owner");
const ids = async (viewer: MemberViewer = board(), filters: DriveFilters = {}) =>
  new Set((await listDocuments(viewer, filters, null)).items.map((x) => x.id));
const set = (...keys: string[]) => new Set(keys.map((k) => d[k]));

// ─── CRUD × actor ──────────────────────────────────────────────────────────

describe("documents: read by actor", () => {
  it("the board sees every live document, owners only published ones for them", async () => {
    expect(await ids(board())).toEqual(new Set(Object.values(d)));
    expect(await ids(ownerOf12())).toEqual(
      set("liftInspection", "liftContract", "letter12", "insurance", "proxy", "gas"),
    );
    expect(await ids(viewerOf(b, "owner2"))).toEqual(
      set("liftInspection", "liftContract", "letter7", "insurance", "proxy", "gas"),
    );
  });

  it("detail and file of a board-only or another unit's document are not found for an owner", async () => {
    for (const id of [d.boardMinutes, d.letter7, d.bylawsInReview]) {
      expect(await getDocumentDetail(ownerOf12(), id as string)).toBeNull();
      expect(await getDocumentFile(ownerOf12(), id as string)).toBeNull();
    }
    expect(await getDocumentDetail(ownerOf12(), d.letter12 as string)).not.toBeNull();
  });

  it("a member of another building (forged building id) reads nothing", async () => {
    expect((await listDocuments(forgedBoard(b), {}, null)).items).toEqual([]);
    expect(await getDocumentDetail(forgedBoard(b), d.liftInspection as string)).toBeNull();
  });

  it("a malformed id is not found, not an error", async () => {
    expect(await getDocumentDetail(board(), "not-a-uuid")).toBeNull();
  });
});

describe("documents: create, update by actor", () => {
  // Its own building: these rows must not change the filter and count tests.
  let c: QaBuilding;
  beforeAll(async () => {
    c = await createQaBuilding();
  });
  const board = () => boardOf(c);
  const ownerOf12 = () => viewerOf(c, "owner");
  const upload = () => ({
    title: "Nový dokument",
    sizeBytes: 1000,
    sha256: randomHex(),
    visibility: "owners" as const,
  });

  it("the board creates an upload; an owner or a forged board cannot (RLS)", async () => {
    const created = await createUpload(board(), upload());
    expect(created.ok).toBe(true);
    await expect(createUpload(ownerOf12() as ReturnType<typeof board>, upload())).rejects.toThrow();
    await expect(createUpload(forgedBoard(c), upload())).rejects.toThrow();
  });

  it("a duplicate file is reported, not created twice", async () => {
    const input = upload();
    const first = await createUpload(board(), input);
    if (!first.ok) throw new Error(first.code);
    await owner("update documents set status = 'review' where id = $1", [first.documentId]);
    const second = await createUpload(board(), { ...input, title: "Jiný název" });
    expect(second).toMatchObject({ ok: false, code: "duplicate" });
  });

  it("visibility and publication change only for the board of the building", async () => {
    const id = await insertDocument(c, { title: "Změna viditelnosti", published: false });
    expect(await setVisibility(board(), id, "board", null)).toEqual({ ok: true });
    expect(await setVisibility(forgedBoard(c), id, "owners", null)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(
      await setVisibility(ownerOf12() as ReturnType<typeof board>, id, "owners", null),
    ).toEqual({ ok: false, code: "not_found" });
    const [row] = await owner<{ visibility: string }>(
      "select visibility::text from documents where id = $1",
      [id],
    );
    expect(row?.visibility).toBe("board");

    expect(await setPublished(board(), id, true)).toMatchObject({ ok: true });
    // Neither the forged board nor an owner can withdraw it: refused or not found.
    await expect(setPublished(forgedBoard(c), id, false).then((r) => r.ok)).resolves.toBe(false);
  });

  it("a document that is not processed cannot be published", async () => {
    const failed = await insertDocument(c, { title: "Selhal", status: "failed", published: false });
    expect(await setPublished(board(), failed, true)).toEqual({
      ok: false,
      code: "not_ready",
    });
  });
});

// ─── filters ───────────────────────────────────────────────────────────────

describe("drive filters", () => {
  it("type", async () => {
    expect(await ids(board(), { docType: "contract" })).toEqual(set("liftContract"));
    expect(await ids(ownerOf12(), { docType: "letter" })).toEqual(set("letter12", "proxy"));
  });

  it("year: the document date's calendar year; undated documents never match", async () => {
    expect(await ids(board(), { year: 2025 })).toEqual(
      set("liftInspection", "boardMinutes", "letter12", "letter7", "gas"),
    );
    expect(await ids(ownerOf12(), { year: 2025 })).toEqual(
      set("liftInspection", "letter12", "gas"),
    );
    expect(await ids(board(), { year: 2023 })).toEqual(new Set());
  });

  it("the year list holds only years the viewer has documents in, newest first", async () => {
    expect((await loadDrive(board(), {})).years).toEqual([2025, 2024]);
    expect((await loadDrive(ownerOf12(), {})).years).toEqual([2025, 2024]);
  });

  it("visibility and review (board)", async () => {
    expect(await ids(board(), { visibility: "unit" })).toEqual(set("letter12", "letter7"));
    expect(await ids(board(), { review: true })).toEqual(set("bylawsInReview"));
  });

  it("an owner's visibility and review parameters are dropped before the data layer", () => {
    const search = DriveSearch.parse({ vis: "board", review: "1", q: "  " });
    expect(driveFilters(search, false)).toEqual({
      q: undefined,
      docType: undefined,
      year: undefined,
      visibility: undefined,
      review: false,
    });
  });

  it("filters combine (AND)", async () => {
    expect(await ids(board(), { docType: "letter", year: 2025, visibility: "unit" })).toEqual(
      set("letter12", "letter7"),
    );
  });
});

// ─── search ────────────────────────────────────────────────────────────────

describe("drive search: case and partial words", () => {
  it("is case-insensitive, also for Czech capitals", async () => {
    expect(await ids(board(), { q: "výtahu" })).toEqual(set("liftInspection", "liftContract"));
    expect(await ids(board(), { q: "ŠIMEK" })).toEqual(set("proxy"));
    expect(await ids(board(), { q: "šimek" })).toEqual(set("proxy"));
  });

  it("matches a partial word anywhere in the title", async () => {
    expect(await ids(board(), { q: "smlou" })).toEqual(set("liftContract", "failedScan"));
    expect(await ids(ownerOf12(), { q: "smlou" })).toEqual(set("liftContract"));
  });

  it("never finds a document the viewer may not see", async () => {
    expect(await ids(ownerOf12(), { q: "výboru" })).toEqual(new Set());
    expect(await ids(ownerOf12(), { q: "jednotky 7" })).toEqual(new Set());
  });
});

describe("QA-03 drive search treats % and _ as LIKE wildcards", () => {
  // Prisma's `contains` does not escape them: "%" lists every document,
  // "_" matches any character.
  it("'%' finds only the title with a percent sign", async () => {
    expect(await ids(board(), { q: "%" })).toEqual(set("insurance"));
  });

  it("'_' finds only the title with an underscore", async () => {
    expect(await ids(board(), { q: "_" })).toEqual(set("failedScan"));
  });
});

describe("QA-01 drive search is diacritic-sensitive", () => {
  // Czech users routinely type without diacritics; the app's own full-text
  // search folds them (cs_simple = simple + unaccent), the drive does not.
  it("'vytah' finds 'výtah' / 'VÝTAHU'", async () => {
    expect(await ids(board(), { q: "vytah" })).toEqual(set("liftInspection", "liftContract"));
  });

  it("'simek' finds 'Šimek'", async () => {
    expect(await ids(board(), { q: "simek" })).toEqual(set("proxy"));
  });

  it("'revíze' (a typo with a diacritic) finds 'Revize'", async () => {
    expect(await ids(board(), { q: "revíze" })).toEqual(set("liftInspection", "gas"));
  });
});

describe("QA-02 drive search ignores the document text", () => {
  // 04-screens § 6 specifies "Hledat podle názvu nebo textu…" and the no-results
  // example "Pro „revize 2019“…"; the build narrowed it to titles (the
  // placeholder now says "Hledat podle názvu…") without a design decision.
  it("a word only in the text ('kotel') finds the document", async () => {
    expect(await ids(board(), { q: "kotel" })).toEqual(set("gas"));
    expect(await ids(ownerOf12(), { q: "kotel" })).toEqual(set("gas"));
  });

  it("text matches never reach past RLS: an owner finds only documents she may see", async () => {
    // Every fixture except the gas report carries "Čl. 1 obecný text".
    expect(await ids(ownerOf12(), { q: "obecny" })).toEqual(
      set("liftInspection", "liftContract", "letter12", "insurance", "proxy"),
    );
    expect((await ids(board(), { q: "obecny" })).has(d.boardMinutes as string)).toBe(true);
  });
});

// ─── counts ────────────────────────────────────────────────────────────────

describe("drive counts", () => {
  it("board: total, to review, unpublished and failed match the rows", async () => {
    const drive = await loadDrive(board(), {});
    const all = await ids(board());
    expect(drive.counts.total).toBe(all.size);
    expect(drive.counts.review).toBe(1);
    expect(drive.counts.failed).toBe(1);
    const [row] = await owner<{ n: number }>(
      "select count(*)::int as n from documents where building_id = $1 and deleted_at is null and not published",
      [b.id],
    );
    expect(drive.counts.unpublished).toBe(row?.n);
  });

  it("owner: the total counts only what she sees", async () => {
    const drive = await loadDrive(ownerOf12(), {});
    expect(drive.counts.total).toBe(6);
    expect(drive.counts.unpublished).toBe(0);
    expect(drive.units).toEqual([]);
  });

  it("the total follows the filters (the 'N dokumentů' line under a filter)", async () => {
    expect((await loadDrive(board(), { docType: "contract" })).counts.total).toBe(1);
    expect((await loadDrive(board(), { q: "výtahu" })).counts.total).toBe(2);
  });
});

// ─── keyset pages ──────────────────────────────────────────────────────────

describe("drive pages (keyset on created_at, id)", () => {
  let p: QaBuilding;
  beforeAll(async () => {
    p = await createQaBuilding();
  });

  async function walk(viewer: ReturnType<typeof viewerOf>, filters: DriveFilters = {}) {
    const pages: string[][] = [];
    let cursor = null;
    for (let i = 0; i < 20; i++) {
      const page = await listDocuments(viewer, filters, cursor);
      pages.push(page.items.map((x) => x.id));
      if (!page.nextCursor) break;
      cursor = decodeCursor(page.nextCursor);
      expect(cursor).not.toBeNull();
    }
    return pages;
  }

  it("an empty drive is one empty page", async () => {
    const page = await listDocuments(boardOf(p), {}, null);
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it("exactly 20 documents are one page without a cursor; the 21st opens a second page", async () => {
    const base = Date.parse("2020-01-01T00:00:00Z");
    for (let i = 0; i < 20; i++) {
      await insertDocument(p, {
        title: `Doc ${i}`,
        createdAt: new Date(base + i * 1000).toISOString(),
      });
    }
    expect((await walk(viewerOf(p, "board"))).map((x) => x.length)).toEqual([20]);
    await insertDocument(p, { title: "Doc 20", createdAt: new Date(base - 1000).toISOString() });
    expect((await walk(viewerOf(p, "board"))).map((x) => x.length)).toEqual([20, 1]);
  });

  it("45 documents with tied timestamps: no repeats, no gaps, newest first, id as tie-break", async () => {
    const tie = "2021-06-01T12:00:00.123Z";
    for (let i = 0; i < 24; i++) {
      // 12 rows share one millisecond, straddling the first page boundary.
      await insertDocument(p, { title: `Tie ${i}`, createdAt: i < 12 ? tie : undefined });
    }
    const pages = await walk(viewerOf(p, "board"));
    const flat = pages.flat();
    expect(pages.map((x) => x.length)).toEqual([20, 20, 5]);
    expect(new Set(flat).size).toBe(45);
    const order = await owner<{ id: string }>(
      "select id::text from documents where building_id = $1 and deleted_at is null order by created_at desc, id desc",
      [p.id],
    );
    expect(flat).toEqual(order.map((r) => r.id));
  });

  it("an owner's pages are full pages of what she may see (RLS before the limit)", async () => {
    for (let i = 0; i < 25; i++) {
      await insertDocument(p, { title: `Výbor ${i}`, visibility: "board", published: false });
    }
    const pages = await walk(viewerOf(p, "owner"));
    expect(pages.map((x) => x.length)).toEqual([20, 20, 5]);
    expect(new Set(pages.flat()).size).toBe(45);
  });

  it("a filtered walk carries the filter to every page", async () => {
    const pages = await walk(viewerOf(p, "board"), { q: "tie" });
    expect(pages.map((x) => x.length)).toEqual([20, 4]);
  });

  it("a tampered cursor is rejected, never read as the first page", () => {
    expect(decodeCursor("garbage")).toBeNull();
    expect(decodeCursor(Buffer.from('{"t":"x","id":"y"}').toString("base64url"))).toBeNull();
    expect(decodeCursor("a".repeat(201))).toBeNull();
  });
});

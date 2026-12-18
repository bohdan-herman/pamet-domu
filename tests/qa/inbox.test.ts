// QA matrix — requests, request_messages, request_reads (docs/qa § Inbox):
// who may create, read, reply, change and mark read; the inbox's status and
// category filters, last-activity order, keyset pages, unread state and the
// chip counts, for the board and owners.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { filtersOf } from "@/features/inbox/filters";
import type { BuildingMember } from "@/server/auth/guards";
import {
  countRequests,
  createRequest,
  getRequestThread,
  listRequests,
  markRequestRead,
  nextUnreadRequestId,
  replyToRequest,
  updateRequest,
  type RequestFilters,
} from "@/server/dal/requests";
import type { RequestCategory } from "@/lib/inbox";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  forgedBoard,
  owner,
  viewerOf,
  type QaBuilding,
  type QaPersona,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let b: QaBuilding;
beforeAll(async () => {
  b = await createQaBuilding();
});

const all: RequestFilters = { status: null, category: null };
const v = (persona: QaPersona) => viewerOf(b, persona);

async function newRequest(
  persona: QaPersona,
  subject = "Kolo ve sklepě",
  category: RequestCategory = "question",
  building = b,
): Promise<string> {
  const result = await createRequest(viewerOf(building, persona), {
    subject,
    category,
    body: "Můžu mít kolo ve sklepě?",
    idempotencyKey: randomUUID(),
  });
  if (!result.ok) throw new Error(result.code);
  return result.requestId;
}

const reply = (
  viewer: BuildingMember,
  requestId: string,
  statusAfter = null as null | "answered" | "closed",
) =>
  replyToRequest(viewer, {
    requestId,
    text: "Odpověď výboru.",
    citations: [],
    aiDrafted: false,
    aiEdited: false,
    statusAfter,
  });

async function walk(viewer: BuildingMember, filters: RequestFilters = all) {
  const pages: string[][] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const page = await listRequests(viewer, filters, cursor);
    pages.push(page.items.map((r) => r.id));
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return pages;
}

// ─── CRUD × actor ──────────────────────────────────────────────────────────

describe("requests: create by actor", () => {
  it("an owner and the board create; the author's name and units are snapshots", async () => {
    const id = await newRequest("owner");
    const [row] = await owner<{ author_name: string; author_units: string; status: string }>(
      "select author_name, author_units, status::text from requests where id = $1",
      [id],
    );
    expect(row).toEqual({
      author_name: "Marie Kopecká-Dvořáčková",
      author_units: "12",
      status: "open",
    });
    await expect(newRequest("board")).resolves.toBeTypeOf("string");
  });

  it("a member of another building cannot create one here (forged building id)", async () => {
    await expect(
      createRequest(forgedBoard(b), {
        subject: "Cizí",
        category: "other",
        body: "x",
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow();
  });
});

describe("requests: read, reply, update, mark read by actor", () => {
  let id: string;
  beforeAll(async () => {
    id = await newRequest("owner", "Klimatizace na balkoně");
  });

  it("the author and the board read the thread; another owner and another building do not", async () => {
    expect((await getRequestThread(v("owner"), id))?.isOwn).toBe(true);
    expect(await getRequestThread(v("board2"), id)).not.toBeNull();
    expect(await getRequestThread(v("owner2"), id)).toBeNull();
    expect(await getRequestThread(forgedBoard(b), id)).toBeNull();
    expect((await listRequests(v("owner2"), all)).items.map((r) => r.id)).not.toContain(id);
  });

  it("another owner cannot reply or mark it read", async () => {
    expect(await reply(v("owner2"), id)).toEqual({ ok: false, code: "not_found" });
    expect(await markRequestRead(v("owner2"), id)).toEqual({ ok: false });
    expect(await reply(forgedBoard(b), id)).toEqual({ ok: false, code: "not_found" });
  });

  it("only the board changes status and category", async () => {
    const asBoard = v("owner") as Parameters<typeof updateRequest>[0];
    expect(await updateRequest(asBoard, { requestId: id, status: "closed" })).toEqual({
      ok: false,
    });
    expect(await updateRequest(forgedBoard(b), { requestId: id, status: "closed" })).toEqual({
      ok: false,
    });
    expect(
      await updateRequest(boardOf(b), { requestId: id, status: "closed", category: "repair" }),
    ).toEqual({ ok: true });
    const [row] = await owner<{ status: string; category: string; closed: boolean }>(
      "select status::text, category::text, closed_at is not null as closed from requests where id = $1",
      [id],
    );
    expect(row).toEqual({ status: "closed", category: "repair", closed: true });
  });

  it("the author's message reopens a closed request; a board reply keeps the status it sets", async () => {
    expect(await reply(v("owner"), id)).toMatchObject({ ok: true });
    expect((await getRequestThread(v("board"), id))?.status).toBe("open");
    expect(await reply(boardOf(b), id, "answered")).toMatchObject({ ok: true });
    expect((await getRequestThread(v("owner"), id))?.status).toBe("answered");
  });

  it("an empty reply is refused", async () => {
    const result = await replyToRequest(boardOf(b), {
      requestId: id,
      text: "   ",
      citations: [],
      aiDrafted: false,
      aiEdited: false,
      statusAfter: null,
    });
    expect(result).toEqual({ ok: false, code: "invalid" });
  });
});

// ─── filters, order, counts ────────────────────────────────────────────────

describe("inbox filters and counts", () => {
  let f: QaBuilding;
  const r: Record<string, string> = {};
  beforeAll(async () => {
    f = await createQaBuilding();
    r.q1 = await newRequest("owner", "Dotaz 1", "question", f);
    r.repair = await newRequest("owner", "Oprava zvonku", "repair", f);
    r.complaint = await newRequest("owner2", "Stížnost na hluk", "complaint", f);
    r.answered = await newRequest("owner2", "Dotaz 2", "question", f);
    r.closed = await newRequest("owner", "Hotovo", "other", f);
    await reply(boardOf(f), r.answered as string, "answered");
    await updateRequest(boardOf(f), { requestId: r.closed as string, status: "closed" });
  });
  const ids = async (persona: QaPersona, filters: RequestFilters) =>
    new Set((await listRequests(viewerOf(f, persona), filters)).items.map((x) => x.id));
  const set = (...keys: string[]) => new Set(keys.map((k) => r[k]));

  it("status", async () => {
    expect(await ids("board", { status: "open", category: null })).toEqual(
      set("q1", "repair", "complaint"),
    );
    expect(await ids("board", { status: "answered", category: null })).toEqual(set("answered"));
    expect(await ids("board", { status: "closed", category: null })).toEqual(set("closed"));
  });

  it("category, and both together", async () => {
    expect(await ids("board", { status: null, category: "question" })).toEqual(
      set("q1", "answered"),
    );
    expect(await ids("board", { status: "open", category: "question" })).toEqual(set("q1"));
    expect(await ids("board", { status: "closed", category: "complaint" })).toEqual(new Set());
  });

  it("an owner filters only her own requests", async () => {
    expect(await ids("owner", all)).toEqual(set("q1", "repair", "closed"));
    expect(await ids("owner", { status: "open", category: null })).toEqual(set("q1", "repair"));
    expect(await ids("owner2", { status: null, category: "complaint" })).toEqual(set("complaint"));
  });

  it("default status: the board starts on open, an owner on all; 'all' lifts it", () => {
    expect(filtersOf("board", {})).toEqual({ status: "open", category: null });
    expect(filtersOf("owner", {})).toEqual({ status: null, category: null });
    expect(filtersOf("board", { status: "all", category: "repair" })).toEqual({
      status: null,
      category: "repair",
    });
  });

  it("chip counts add up to the rows, per viewer", async () => {
    for (const persona of ["board", "owner", "owner2"] as const) {
      const counts = await countRequests(viewerOf(f, persona));
      const rows = (await walk(viewerOf(f, persona))).flat().length;
      expect(counts.open + counts.answered + counts.closed).toBe(rows);
    }
    expect(await countRequests(viewerOf(f, "owner"))).toMatchObject({
      open: 2,
      answered: 0,
      closed: 1,
    });
  });

  it("newest activity first: a new message moves a request to the top", async () => {
    const before = (await listRequests(viewerOf(f, "board"), all)).items.map((x) => x.id);
    expect(before[0]).toBe(r.answered); // the board's reply was the last activity
    await reply(viewerOf(f, "owner"), r.q1 as string);
    const after = (await listRequests(viewerOf(f, "board"), all)).items.map((x) => x.id);
    expect(after[0]).toBe(r.q1);
  });
});

describe("unread state per member", () => {
  let u: QaBuilding;
  beforeAll(async () => {
    u = await createQaBuilding();
  });
  const unread = async (persona: QaPersona) => (await countRequests(viewerOf(u, persona))).unread;
  const rowUnread = async (persona: QaPersona, id: string) =>
    (await listRequests(viewerOf(u, persona), all)).items.find((x) => x.id === id)?.unread;

  it("a new request is unread for every board member, read for its author", async () => {
    const id = await newRequest("owner", "Nová", "question", u);
    expect(await unread("board")).toBe(1);
    expect(await unread("board2")).toBe(1);
    expect(await unread("owner")).toBe(0);
    expect(await rowUnread("owner", id)).toBe(false);

    await markRequestRead(viewerOf(u, "board"), id);
    expect(await unread("board")).toBe(0);
    expect(await unread("board2")).toBe(1); // per member, not per board

    await reply(boardOf(u, "board2"), id, "answered");
    expect(await unread("board2")).toBe(0); // the sender has read her own reply
    expect(await unread("board")).toBe(1); // a colleague's reply is new to her
    expect(await unread("owner")).toBe(1);
    expect(await rowUnread("owner", id)).toBe(true);

    await markRequestRead(viewerOf(u, "owner"), id);
    expect(await unread("owner")).toBe(0);
  });

  it("the next unread request skips read and closed ones", async () => {
    const a = await newRequest("owner2", "A", "question", u);
    const c = await newRequest("owner2", "C", "question", u);
    await updateRequest(boardOf(u), { requestId: c, status: "closed" });
    const board = viewerOf(u, "board");
    expect(await nextUnreadRequestId(board, randomUUID())).toBe(a);
    await markRequestRead(board, a);
    expect(await nextUnreadRequestId(board, randomUUID())).toBeNull();
  });

  it("observed: a status change alone does not make the request unread for its author", async () => {
    const id = await newRequest("owner", "Stav", "question", u);
    await updateRequest(boardOf(u), { requestId: id, status: "closed" });
    expect(await rowUnread("owner", id)).toBe(false);
  });
});

// ─── keyset pages ──────────────────────────────────────────────────────────

describe("inbox pages (keyset on last_activity_at, id)", () => {
  let p: QaBuilding;
  beforeAll(async () => {
    p = await createQaBuilding();
  });

  it("an empty inbox is one empty page", async () => {
    expect(await listRequests(viewerOf(p, "board"), all)).toEqual({ items: [], nextCursor: null });
  });

  it("45 requests with tied activity: no repeats, no gaps, the SQL order", async () => {
    const created: string[] = [];
    for (let i = 0; i < 45; i++) {
      created.push(
        await newRequest(i % 3 === 0 ? "owner" : "owner2", `Žádost ${i}`, "question", p),
      );
    }
    // 15 requests share one millisecond of activity across the first page boundary.
    await owner(
      "update requests set last_activity_at = '2026-01-01T10:00:00.123Z' where id = any($1::uuid[])",
      [created.slice(10, 25)],
    );
    const pages = await walk(viewerOf(p, "board"));
    expect(pages.map((x) => x.length)).toEqual([20, 20, 5]);
    const order = await owner<{ id: string }>(
      "select id::text from requests where building_id = $1 order by last_activity_at desc, id desc",
      [p.id],
    );
    expect(pages.flat()).toEqual(order.map((x) => x.id));
  });

  it("an owner pages through her own 15 in one page", async () => {
    const pages = await walk(viewerOf(p, "owner"));
    expect(pages.map((x) => x.length)).toEqual([15]);
  });

  it("a filtered walk keeps the filter on every page", async () => {
    const pages = await walk(viewerOf(p, "board"), { status: "open", category: "question" });
    expect(pages.flat()).toHaveLength(45);
    expect((await walk(viewerOf(p, "board"), { status: "closed", category: null })).flat()).toEqual(
      [],
    );
  });
});

describe("QA-04 a tampered inbox cursor returns the first page again", () => {
  // loadMoreRequestsAction passes the raw cursor through; decodeCursor's null
  // means "no cursor", so the client appends page 1 to the list a second time
  // (the drive's loadMore and MCP list_documents refuse an invalid cursor).
  let t: QaBuilding;
  beforeAll(async () => {
    t = await createQaBuilding();
    for (let i = 0; i < 3; i++) await newRequest("owner", `Žádost ${i}`, "question", t);
  });

  it("an undecodable cursor yields no rows (or an error), never page 1", async () => {
    const page = await listRequests(viewerOf(t, "board"), all, "garbage").catch(() => null);
    expect(page?.items ?? []).toEqual([]);
  });
});

// The inbox data layer against real Postgres (M5.1, M5.2, M5.5): who sees
// which requests, unread counts for the author and the board, replies with
// verified sources, the owner's view of a board-only source, status
// changes, announcements and the deadline row's "Přiřadit" / "Odložit".
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import { listAnnouncements, publishAnnouncement } from "@/server/dal/announcements";
import { listBoardPeople } from "@/server/dal/members";
import { assignObligation, listObligations, postponeObligation } from "@/server/dal/registers";
import {
  countRequests,
  createRequest,
  getRequestThread,
  listRequests,
  markRequestRead,
  replyToRequest,
  updateRequest,
} from "@/server/dal/requests";
import { marker } from "@/lib/ask";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
beforeAll(async () => {
  w = await createWorld();
  // The owners' document is published: owners read its chunk, never the board one's.
  await ownerQuery("update documents set published = true where id = $1", [w.documents.owners]);
});

const member = (persona: "owner" | "otherOwner" | "board"): BuildingMember => ({
  userId: w.users[persona],
  buildingId: w.buildingA,
  membershipId: randomUUID(),
  role: persona === "board" ? "board" : "owner",
  unitIds: persona === "owner" ? [w.units.a12] : [],
});
const board = () => member("board") as BoardViewer;
const all = { status: null, category: null };

async function newRequest(persona: "owner" | "otherOwner", subject = "Kolo ve sklepě") {
  const result = await createRequest(member(persona), {
    subject,
    category: "question",
    body: "Můžu mít kolo ve sklepě?",
    idempotencyKey: randomUUID(),
  });
  if (!result.ok) throw new Error(result.code);
  return result.requestId;
}

describe("listRequests", () => {
  it("shows an owner her own requests and the board all of them", async () => {
    const mine = await newRequest("owner");
    const theirs = await newRequest("otherOwner");
    const ownIds = (await listRequests(member("owner"), all)).items.map((r) => r.id);
    expect(ownIds).toContain(mine);
    expect(ownIds).not.toContain(theirs);
    const boardIds = (await listRequests(board(), all)).items.map((r) => r.id);
    expect(boardIds).toEqual(expect.arrayContaining([mine, theirs]));
  });

  it("pages by last activity without gaps or repeats", async () => {
    for (let i = 0; i < 22; i++) await newRequest("otherOwner", `Žádost ${i}`);
    const first = await listRequests(board(), all);
    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const second = await listRequests(board(), all, first.nextCursor);
    const ids = [...first.items, ...second.items].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("filters by status and category", async () => {
    const id = await newRequest("owner");
    await updateRequest(board(), { requestId: id, status: "closed", category: "repair" });
    const closed = await listRequests(board(), { status: "closed", category: "repair" });
    expect(closed.items.map((r) => r.id)).toContain(id);
    const open = await listRequests(board(), { status: "open", category: null });
    expect(open.items.map((r) => r.id)).not.toContain(id);
  });
});

describe("unread", () => {
  it("is unread for the board until opened, and for the author after a reply", async () => {
    const id = await newRequest("owner");
    const rowFor = async (v: BuildingMember) =>
      (await listRequests(v, all)).items.find((r) => r.id === id);

    expect((await rowFor(board()))?.unread).toBe(true);
    expect((await rowFor(member("owner")))?.unread).toBe(false);
    const before = (await countRequests(board())).unread;

    await markRequestRead(board(), id);
    expect((await rowFor(board()))?.unread).toBe(false);
    expect((await countRequests(board())).unread).toBe(before - 1);

    await replyToRequest(board(), {
      requestId: id,
      text: "Ano, kolo může být ve sklepě.",
      citations: [],
      aiDrafted: false,
      aiEdited: false,
      statusAfter: "answered",
    });
    expect((await rowFor(member("owner")))?.unread).toBe(true);
    expect((await rowFor(board()))?.unread).toBe(false);
    await markRequestRead(member("owner"), id);
    expect((await rowFor(member("owner")))?.unread).toBe(false);
  });

  it("cannot mark someone else's request read", async () => {
    const id = await newRequest("owner");
    expect(await markRequestRead(member("otherOwner"), id)).toEqual({ ok: false });
  });
});

describe("replyToRequest", () => {
  const claim = (chunkId: string, quote = "canary text") => ({
    n: 1,
    chunkId,
    page: 1,
    charStart: 6,
    charEnd: 17,
    quote,
  });

  it("keeps a verified source, renumbers it and sets the status", async () => {
    const id = await newRequest("owner");
    const result = await replyToRequest(board(), {
      requestId: id,
      text: "Ano.[1] Ne.[2]",
      citations: [claim(w.chunks.owners), { ...claim(w.chunks.board), n: 2, quote: "invented" }],
      aiDrafted: true,
      aiEdited: true,
      statusAfter: "answered",
    });
    expect(result).toMatchObject({ ok: true, authorName: expect.any(String) });
    const thread = await getRequestThread(board(), id);
    const reply = thread?.messages.at(-1);
    expect(reply?.body).toBe(`Ano.${marker(1)} Ne.[2]`);
    expect(reply?.citations.map((c) => c.chunkId)).toEqual([w.chunks.owners]);
    expect(reply).toMatchObject({ isBoardReply: true, aiDrafted: true, aiEdited: true });
    expect(thread?.status).toBe("answered");
  });

  it("shows the owner a board-only source without its title or quote", async () => {
    const id = await newRequest("owner");
    await replyToRequest(board(), {
      requestId: id,
      text: "Podle zápisu.[1]",
      citations: [claim(w.chunks.board)],
      aiDrafted: true,
      aiEdited: false,
      statusAfter: null,
    });
    const ownerView = (await getRequestThread(member("owner"), id))?.messages.at(-1);
    expect(ownerView?.citations[0]).toMatchObject({ revoked: true, title: "", quote: null });
    const boardView = (await getRequestThread(board(), id))?.messages.at(-1);
    expect(boardView?.citations[0]).toMatchObject({ revoked: false, quote: "canary text" });
  });

  it("drops an owner's claimed sources and never marks her message as AI", async () => {
    const id = await newRequest("owner");
    await replyToRequest(member("owner"), {
      requestId: id,
      text: "Děkuji.[1]",
      citations: [claim(w.chunks.owners)],
      aiDrafted: true,
      aiEdited: false,
      statusAfter: "closed",
    });
    const thread = await getRequestThread(member("owner"), id);
    expect(thread?.messages.at(-1)).toMatchObject({
      body: "Děkuji.[1]",
      citations: [],
      aiDrafted: false,
      isBoardReply: false,
    });
    expect(thread?.status).toBe("open");
  });

  it("does not let an owner write into someone else's request", async () => {
    const id = await newRequest("owner");
    expect(
      await replyToRequest(member("otherOwner"), {
        requestId: id,
        text: "Ahoj",
        citations: [],
        aiDrafted: false,
        aiEdited: false,
        statusAfter: null,
      }),
    ).toEqual({ ok: false, code: "not_found" });
  });
});

describe("announcements", () => {
  it("publishes for every member and hides expired ones from the home", async () => {
    await publishAnnouncement(board(), {
      title: "Úklid sklepa",
      body: "V sobotu.",
      validUntil: "2020-01-01",
    });
    const all = await listAnnouncements(member("otherOwner"));
    expect(all.map((a) => a.title)).toContain("Úklid sklepa");
    const current = await listAnnouncements(member("otherOwner"), { currentOn: "2026-12-14" });
    expect(current.map((a) => a.title)).not.toContain("Úklid sklepa");
    expect(current.map((a) => a.title)).toContain("Odečty vodoměrů");
  });
});

describe("deadline row menu", () => {
  it("assigns an active board member and shows the name only to the board", async () => {
    const people = await listBoardPeople(board());
    expect(people.map((p) => p.userId)).toEqual([w.users.board]);
    expect(
      await assignObligation(board(), {
        obligationId: w.registers.obligation,
        assigneeId: w.users.board,
      }),
    ).toEqual({ ok: true });
    const forBoard = await listObligations(board(), { withDismissed: true });
    expect(forBoard.find((o) => o.id === w.registers.obligation)?.assignee?.id).toBe(w.users.board);
    const forOwner = await listObligations(member("owner"));
    expect(forOwner.find((o) => o.id === w.registers.obligation)?.assignee).toBeNull();
  });

  it("refuses an owner as the assignee", async () => {
    expect(
      await assignObligation(board(), {
        obligationId: w.registers.obligation,
        assigneeId: w.users.owner,
      }),
    ).toEqual({ ok: false, code: "not_found" });
  });

  it("postpones to a new date", async () => {
    await postponeObligation(board(), {
      obligationId: w.registers.obligation,
      dueOn: "2027-02-01",
    });
    const row = (await listObligations(board())).find((o) => o.id === w.registers.obligation);
    expect(row?.dueOn).toBe("2027-02-01");
  });
});

describe("a reply's sources (security review L2)", () => {
  it("keeps only chunks of the request's own building, even for a member of both", async () => {
    // otherBoard runs building B; make them a board member of A as well.
    await ownerQuery(
      `insert into memberships (building_id, user_id, role, status) values ($1, $2, 'board', 'active')`,
      [w.buildingA, w.users.otherBoard],
    );
    const documentId = randomUUID();
    const chunkId = randomUUID();
    const text = "Kola se v domě B ukládají v kolárně u vchodu.";
    await ownerQuery(
      `insert into documents (id, building_id, title, visibility, published, status, file_key,
         file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
       values ($1, $2, 'Domovní řád B', 'owners', true, 'ready', $3, $4, 'application/pdf', 10, 1, $5)`,
      [
        documentId,
        w.buildingB,
        `b/${w.buildingB}/d/${documentId}/v1.pdf`,
        "b".repeat(64),
        w.users.otherBoard,
      ],
    );
    await ownerQuery(
      `insert into chunks (id, document_id, building_id, visibility, published, ordinal, page_from,
         page_to, char_start, char_end, heading, text, token_count, content_hash)
       values ($1, $2, $3, 'owners', true, 0, 1, 1, 0, $4, null, $5, 10, $6)`,
      [chunkId, documentId, w.buildingB, text.length, text, "a".repeat(64)],
    );
    const requestId = await newRequest("owner");
    const both: BuildingMember = {
      userId: w.users.otherBoard,
      buildingId: w.buildingA,
      membershipId: randomUUID(),
      role: "board",
      unitIds: [],
    };
    const result = await replyToRequest(both, {
      requestId,
      text: `Kola patří do kolárny.${marker(1)}`,
      citations: [{ n: 1, chunkId, page: 1, charStart: 0, charEnd: text.length, quote: text }],
      aiDrafted: true,
      aiEdited: false,
      statusAfter: "answered",
    });
    expect(result.ok).toBe(true);
    const [stored] = await ownerQuery<{ citations: unknown[] }>(
      `select citations from request_messages where request_id = $1 and is_board_reply`,
      [requestId],
    );
    expect(stored?.citations).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain("domě B");
  });
});

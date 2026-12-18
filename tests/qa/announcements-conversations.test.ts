// QA matrix — announcements and their drafts (docs/qa § Announcements),
// conversations and messages (§ Ask): publish / draft / discard by actor,
// the list's "current on" filter and order; who reads which conversation,
// starting one, and the conversation list's order.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createAnnouncementDraft,
  discardAnnouncementDraft,
  listAnnouncementDrafts,
  listAnnouncements,
  publishAnnouncement,
  type BoardMember,
} from "@/server/dal/announcements";
import { getConversation, listConversations, startTurn } from "@/server/dal/conversations";
import { fakeEmbedder } from "@/server/retrieval/embed";
import { disconnect } from "../support/rls-module";
import {
  createQaBuilding,
  forgedBoard,
  owner,
  viewerOf,
  type QaBuilding,
  type QaPersona,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const asBoard = (b: QaBuilding, persona: QaPersona) => viewerOf(b, persona) as BoardMember;
const publish = (viewer: BoardMember, title: string, validUntil: string | null = null) =>
  publishAnnouncement(viewer, { title, body: "Text oznámení.", validUntil });

// ─── announcements ─────────────────────────────────────────────────────────

describe("announcements: CRUD by actor", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
  });

  it("the board publishes; an owner or another building's board cannot", async () => {
    expect(await publish(asBoard(b, "board"), "Odečty vodoměrů")).toMatchObject({
      id: expect.any(String),
    });
    await expect(publish(asBoard(b, "owner"), "Podvrh")).rejects.toThrow();
    await expect(publish(forgedBoard(b) as BoardMember, "Cizí")).rejects.toThrow();
  });

  it("every member reads published ones; another building none", async () => {
    for (const persona of ["board", "board2", "owner", "owner2"] as const) {
      expect((await listAnnouncements(viewerOf(b, persona))).map((a) => a.title)).toEqual([
        "Odečty vodoměrů",
      ]);
    }
    expect(await listAnnouncements(forgedBoard(b))).toEqual([]);
  });

  it("drafts: the board's only; an owner sees none and cannot discard one", async () => {
    const draft = await createAnnouncementDraft(asBoard(b, "board"), {
      title: "Úklid sklepa",
      body: "Návrh od asistenta.",
    });
    expect((await listAnnouncementDrafts(asBoard(b, "board2"))).map((d) => d.id)).toEqual([
      draft.id,
    ]);
    expect(await listAnnouncementDrafts(asBoard(b, "owner"))).toEqual([]);
    expect((await listAnnouncements(viewerOf(b, "owner"))).map((a) => a.title)).not.toContain(
      "Úklid sklepa",
    );
    expect(await discardAnnouncementDraft(asBoard(b, "owner"), draft.id)).toBe(false);
    expect(await discardAnnouncementDraft(forgedBoard(b) as BoardMember, draft.id)).toBe(false);
    expect(await discardAnnouncementDraft(asBoard(b, "board"), draft.id)).toBe(true);
    expect(await discardAnnouncementDraft(asBoard(b, "board"), draft.id)).toBe(false);
    expect(
      await publishAnnouncement(asBoard(b, "board"), {
        title: "x",
        body: "y",
        validUntil: null,
        draftId: draft.id,
      }),
    ).toBeNull();
  });

  it("an owner cannot create a draft either", async () => {
    await expect(
      createAnnouncementDraft(asBoard(b, "owner"), { title: "x", body: "y" }),
    ).rejects.toThrow();
  });
});

describe("announcement list: 'current on' and order", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
    await publish(asBoard(b, "board"), "Bez konce");
    await publish(asBoard(b, "board"), "Platí dnes", "2026-12-17");
    await publish(asBoard(b, "board"), "Skončilo včera", "2026-12-16");
  });

  it("the home shows those valid today (inclusive) or without an end", async () => {
    const titles = (await listAnnouncements(viewerOf(b, "owner"), { currentOn: "2026-12-17" })).map(
      (a) => a.title,
    );
    expect(new Set(titles)).toEqual(new Set(["Bez konce", "Platí dnes"]));
  });

  it("the inbox tab shows all, newest first, id as tie-break", async () => {
    // All three were published in one second; make two share a timestamp.
    await owner(
      "update announcements set published_at = '2026-12-01T10:00:00Z' where building_id = $1",
      [b.id],
    );
    const rows = await listAnnouncements(viewerOf(b, "owner"));
    const order = await owner<{ id: string }>(
      "select id::text from announcements where building_id = $1 and status = 'published' order by published_at desc, id desc",
      [b.id],
    );
    expect(rows.map((a) => a.id)).toEqual(order.map((r) => r.id));
  });
});

describe("a draft published by another board member carries the publisher's name", () => {
  // Verified: the author_snapshot trigger also fires on an update of
  // author_id (migration 20261215100000), so the name follows the publisher.
  let b: QaBuilding;
  let publishedId: string;
  beforeAll(async () => {
    b = await createQaBuilding();
    const draft = await createAnnouncementDraft(asBoard(b, "board"), {
      title: "Úklid sklepa",
      body: "Návrh od asistenta.",
    });
    const result = await publishAnnouncement(asBoard(b, "board2"), {
      title: "Úklid sklepa v sobotu",
      body: "Upravený text.",
      validUntil: null,
      draftId: draft.id,
    });
    publishedId = result?.id as string;
  });

  it("author id is the publisher", async () => {
    const [row] = await owner<{ author_id: string }>(
      "select author_id::text from announcements where id = $1",
      [publishedId],
    );
    expect(row?.author_id).toBe(b.users.board2);
  });

  it("owners read the publisher's name", async () => {
    const [shown] = await listAnnouncements(viewerOf(b, "owner"));
    expect(shown?.authorName).toBe("Petr Šimek");
  });
});

// ─── conversations ─────────────────────────────────────────────────────────

describe("conversations: CRUD by actor, list order", () => {
  let b: QaBuilding;
  const c: Record<string, string> = {};
  beforeAll(async () => {
    b = await createQaBuilding();
    const add = async (persona: QaPersona, title: string, lastMessageAt: string) => {
      const [row] = await owner<{ id: string }>(
        `insert into conversations (building_id, user_id, title, last_message_at)
         values ($1, $2, $3, $4::timestamptz) returning id::text`,
        [b.id, b.users[persona], title, lastMessageAt],
      );
      return row?.id as string;
    };
    c.old = await add("owner", "Smím mít psa?", "2026-12-01T10:00:00Z");
    c.newer = await add("owner", "Noční klid?", "2026-12-10T10:00:00Z");
    c.theirs = await add("owner2", "Okna?", "2026-12-12T10:00:00Z");
    c.boardOwn = await add("board", "Revize?", "2026-12-13T10:00:00Z");
  });

  it("a conversation is private to its asker, also from the board", async () => {
    expect((await listConversations(viewerOf(b, "owner"))).map((x) => x.id)).toEqual([
      c.newer,
      c.old,
    ]);
    expect((await listConversations(viewerOf(b, "board"))).map((x) => x.id)).toEqual([c.boardOwn]);
    expect(await getConversation(viewerOf(b, "board"), c.old as string)).toBeNull();
    expect(await getConversation(viewerOf(b, "owner2"), c.old as string)).toBeNull();
    expect(await getConversation(forgedBoard(b), c.old as string)).toBeNull();
    expect(await getConversation(viewerOf(b, "owner"), c.old as string)).not.toBeNull();
  });

  it("starting a turn with nothing to retrieve creates the conversation without a model call", async () => {
    const [vector] = await fakeEmbedder(["Smím mít kolo na chodbě?"]);
    const input = {
      conversationId: null,
      question: "Smím mít kolo na chodbě?",
      idempotencyKey: randomUUID(),
      vector: vector as number[],
      minSimilarity: 0.99,
      model: "m",
      promptVersion: "answer.v1",
      estimateMicroUsd: 1000,
      limits: {
        userDayMicroUsd: 300_000,
        buildingMonthMicroUsd: 2_000_000,
        globalMonthMicroUsd: 5_000_000,
      },
    };
    const turn = await startTurn(viewerOf(b, "owner2"), input);
    expect(turn).toMatchObject({ ok: true, kind: "not_found" });
    if (!turn.ok) return;
    expect((await listConversations(viewerOf(b, "owner2")))[0]?.id).toBe(turn.conversationId);
    // Another member cannot continue it.
    const foreign = await startTurn(viewerOf(b, "owner"), {
      ...input,
      conversationId: turn.conversationId,
      idempotencyKey: randomUUID(),
    });
    expect(foreign).toEqual({ ok: false, code: "not_found" });
  });

  it("observed: there is no rename or delete of a conversation (not offered)", async () => {
    const dal = await import("@/server/dal/conversations");
    expect(Object.keys(dal).filter((k) => /delete|remove|archive|rename/i.test(k))).toEqual([]);
  });
});

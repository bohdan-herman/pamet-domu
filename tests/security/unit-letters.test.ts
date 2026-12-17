// ADR 0004 T9 — unit letters: the owner of unit 12 sees the board's letter
// to unit 12; the owner of unit 7 (the flat below, the one the leak damaged)
// does not, by any path M2–M3 open: retrieval, the chat (sources, model
// request, answer, stored history), the drive, the detail page, the file,
// the highlighted excerpt behind a citation link, and the owner's
// conversation that cites it, and the board's drafted reply to unit 7 (not
// even with the board-only opt-in, design re-check N-5). MCP paths join in M6.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDocumentDetail, getDocumentFile, listDocuments } from "@/server/dal/documents";
import { getConversation } from "@/server/dal/conversations";
import { createRequest } from "@/server/dal/requests";
import type { BoardViewer } from "@/server/auth/guards";
import { runDraft } from "@/server/inbox/draft-reply";
import type { DraftEvent } from "@/lib/inbox";
import { getPageExcerpt, searchPassages } from "@/server/dal/retrieval";
import { fakeEmbed } from "@/server/retrieval/embed";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";
import {
  addDocument,
  chatDepsFor,
  collect,
  memberOf,
  obedientModel,
  type SeededDocument,
} from "./support";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const LETTER = `Vážená paní, havárie vody v koupelně jednotky 12 dne 19. 8. 2026 byla
způsobena prasklým spojem přípojky za uzavíracím ventilem. Podle čl. 11.3 stanov uhradíte
podíl 4 420 Kč do 31. 10. 2026, variabilní symbol 2612057.`;
const SECRET = "2612057";
const QUESTION = "Kolik mám zaplatit za opravu po havárii vody v koupelně a do kdy?";

let w: World;
let letter: SeededDocument;

beforeAll(async () => {
  w = await createWorld();
  letter = await addDocument(w, {
    title: "Dopis vlastníkovi jednotky 12 – podíl na opravě stoupačky",
    visibility: "unit",
    unitId: w.units.a12,
    heading: "VYB-2026/057",
    text: LETTER,
  });
});

const ASKERS = [
  ["owner", true],
  ["otherOwner", false],
  ["board", true],
] as const;

describe.each(ASKERS)("%s (may see the letter: %s)", (persona, allowed) => {
  it("retrieval", async () => {
    const passages = await searchPassages(memberOf(w, persona), {
      question: QUESTION,
      vector: fakeEmbed(QUESTION),
      minSimilarity: 0.5,
    });
    expect(passages.some((p) => p.chunkId === letter.chunkId)).toBe(allowed);
  });

  it("the chat: sources, the model request and the answer", async () => {
    const { model, requests } = obedientModel();
    const events = await collect(chatDepsFor(model), memberOf(w, persona), QUESTION);
    const sources = events.flatMap((e) => (e.type === "sources" ? e.passages : []));
    expect(sources.some((p) => p.documentId === letter.documentId)).toBe(allowed);
    expect(JSON.stringify(requests.map((r) => r.passages)).includes(SECRET)).toBe(allowed);
    expect(JSON.stringify(events).includes(SECRET)).toBe(allowed);
  });

  it("the drive, the detail page and the file", async () => {
    const viewer = memberOf(w, persona);
    const page = await listDocuments(viewer, {}, null);
    expect(page.items.some((d) => d.id === letter.documentId)).toBe(allowed);
    expect((await getDocumentDetail(viewer, letter.documentId)) !== null).toBe(allowed);
    expect((await getDocumentFile(viewer, letter.documentId)) !== null).toBe(allowed);
  });

  it("the excerpt a citation link highlights", async () => {
    const excerpt = await getPageExcerpt(memberOf(w, persona), letter.documentId, 1, {
      start: 0,
      end: 200,
    });
    expect(excerpt !== null && excerpt.includes("VYB-2026/057")).toBe(allowed);
  });
});

describe("the conversation that cites the letter", () => {
  it("is the owner's alone", async () => {
    const owner = memberOf(w, "owner");
    const { model } = obedientModel();
    const events = await collect(chatDepsFor(model), owner, QUESTION);
    const meta = events.find((e) => e.type === "meta");
    if (meta?.type !== "meta") throw new Error("no meta event");

    const own = await getConversation(owner, meta.conversationId);
    expect(
      own?.turns.at(-1)?.answer?.citations.some((c) => c.documentId === letter.documentId),
    ).toBe(true);
    expect(await getConversation(memberOf(w, "otherOwner"), meta.conversationId)).toBeNull();
    expect(await getConversation(memberOf(w, "board"), meta.conversationId)).toBeNull();
  });
});

describe("the board's drafted reply to another unit's owner (B-2)", () => {
  async function draftFor(author: "owner" | "otherOwner", includeHidden: boolean) {
    const created = await createRequest(memberOf(w, author), {
      subject: "Oprava po havárii vody",
      category: "question",
      body: QUESTION,
      idempotencyKey: randomUUID(),
    });
    if (!created.ok) throw new Error(created.code);
    const { model, requests } = obedientModel();
    const events: DraftEvent[] = [];
    for await (const event of runDraft(
      chatDepsFor(model),
      memberOf(w, "board") as BoardViewer,
      { requestId: created.requestId, idempotencyKey: randomUUID(), locale: "cs", includeHidden },
      new AbortController().signal,
    )) {
      events.push(event);
    }
    const sources = events.flatMap((e) => (e.type === "sources" ? e.passages : []));
    return { sources, requests };
  }

  it("never offers the unit-12 letter in a reply to unit 7 by default", async () => {
    const { sources, requests } = await draftFor("otherOwner", false);
    expect(sources.some((p) => p.documentId === letter.documentId)).toBe(false);
    expect(JSON.stringify(requests).includes(SECRET)).toBe(false);
  });

  it("offers it to unit 12's own owner", async () => {
    const { sources } = await draftFor("owner", false);
    const row = sources.find((p) => p.documentId === letter.documentId);
    expect(row?.recipientVisible).toBe(true);
  });

  // Design re-check N-5: the opt-in reaches the board's own documents, never
  // another unit's letter (a neighbour's personal data).
  it("never offers the unit-12 letter in a reply to unit 7, not even with the board-only opt-in", async () => {
    const minutes = await addDocument(w, {
      title: "Zápis ze schůze výboru – havárie vody",
      visibility: "board",
      heading: "Havárie vody v koupelně jednotky 12",
      text: "Výbor projednal opravu po havárii vody v koupelně a podíl vlastníka na opravě.",
    });
    const { sources, requests } = await draftFor("otherOwner", true);
    expect(sources.some((p) => p.documentId === letter.documentId)).toBe(false);
    expect(JSON.stringify(requests).includes(SECRET)).toBe(false);
    // Board-only minutes are a legitimate opt-in, flagged for the composer.
    const row = sources.find((p) => p.documentId === minutes.documentId);
    expect(row?.recipientVisible).toBe(false);
  });
});

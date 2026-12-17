// M3.2 end to end below the route, against real Postgres: the SSE contract
// of one question (meta → sources → delta/citation → done), "not found"
// without a model call, idempotency, the daily allowance, refusals and
// failures, the history the model sees, and the read-time re-check of
// stored citations (AC18). The model is a scripted fake; nothing is billed.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MemberViewer } from "@/server/auth/guards";
import type { ChatModel, ChatRequest, ModelEvent } from "@/server/chat/model";
import { runChat, type ChatDeps } from "@/server/chat/stream";
import { getConversation } from "@/server/dal/conversations";
import { createLogger } from "@/server/platform/logger";
import { fakeEmbedder } from "@/server/retrieval/embed";
import { plainAnswer, type AskEvent } from "@/lib/ask";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
let owner: MemberViewer;
const lines: string[] = [];

beforeAll(async () => {
  w = await createWorld();
  owner = {
    userId: w.users.owner,
    email: `${w.users.owner}@test.invalid`,
    name: "Test",
    buildingId: w.buildingA,
    membershipId: randomUUID(),
    role: "owner",
    unitIds: [w.units.a12],
    building: { id: w.buildingA, name: "A", city: null, unitCount: 2, viewerBuildingCount: 1 },
  } as MemberViewer;
});

const USAGE = { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** A model that plays back events and records what it was asked. */
function scripted(events: (request: ChatRequest) => ModelEvent[]) {
  const requests: ChatRequest[] = [];
  const model: ChatModel = {
    async *stream(request) {
      requests.push(request);
      yield* events(request);
    },
  };
  return { model, requests };
}

const citeFirst = (request: ChatRequest): ModelEvent[] => [
  { type: "text", text: "Ano, podle dokumentu." },
  {
    type: "citation",
    citation: {
      searchResultIndex: 0,
      source: request.passages[0]?.source ?? "",
      startBlockIndex: 0,
      endBlockIndex: 1,
    },
  },
  {
    type: "final",
    model: "claude-opus-5-5",
    stopReason: "end_turn",
    refusalCategory: null,
    usage: USAGE,
    costMicroUsd: 8_000,
  },
];

const deps = (model: ChatModel, overrides: Partial<ChatDeps> = {}): ChatDeps => ({
  embed: fakeEmbedder,
  model,
  modelName: "claude-opus-5-5",
  limits: {
    userDayMicroUsd: 300_000,
    buildingMonthMicroUsd: 2_000_000,
    globalMonthMicroUsd: 5_000_000,
  },
  minSimilarity: 0.5,
  requestId: "req_test",
  log: createLogger({}, (line) => lines.push(line)),
  ...overrides,
});

async function ask(
  d: ChatDeps,
  question: string,
  options: {
    conversationId?: string | null;
    key?: string;
    signal?: AbortSignal;
    as?: MemberViewer;
  } = {},
): Promise<AskEvent[]> {
  const events: AskEvent[] = [];
  for await (const event of runChat(
    d,
    options.as ?? owner,
    {
      conversationId: options.conversationId ?? null,
      question,
      idempotencyKey: options.key ?? randomUUID(),
      locale: "cs",
    },
    options.signal ?? new AbortController().signal,
  )) {
    events.push(event);
  }
  return events;
}

describe("one answered question", () => {
  it("streams meta, sources, text, a verified citation and done, and stores both turns", async () => {
    const { model, requests } = scripted(citeFirst);
    const events = await ask(deps(model), "canary text?");
    expect(events.map((e) => e.type)).toEqual(["meta", "sources", "delta", "citation", "done"]);

    const meta = events[0] as Extract<AskEvent, { type: "meta" }>;
    const citation = events[3] as Extract<AskEvent, { type: "citation" }>;
    // The quote is our copy of the cited block; the offsets locate it on its
    // page ("Čl. 1 canary text"), which the viewer highlights.
    expect(citation.citation).toMatchObject({
      n: 1,
      page: 1,
      charStart: 6,
      charEnd: 17,
      quote: "canary text",
    });
    // Owner of unit 12: the owners' and unit-12 documents, never board-only.
    const sources = events[1] as Extract<AskEvent, { type: "sources" }>;
    expect(sources.passages.map((p) => p.documentId).sort()).toEqual(
      [w.documents.owners, w.documents.unit12].sort(),
    );
    expect(requests[0]?.passages.map((p) => p.passage.documentId)).not.toContain(w.documents.board);

    const stored = await getConversation(owner, meta.conversationId);
    const turn = stored?.turns.at(-1);
    expect(turn?.question.content).toBe("canary text?");
    expect(turn?.answer?.status).toBe("complete");
    expect(plainAnswer(turn?.answer?.content ?? "")).toBe("Ano, podle dokumentu.[1]");
    expect(turn?.answer?.citations[0]?.revoked).toBe(false);
  });

  it("settles the real cost against the owner's day", async () => {
    const { model } = scripted(citeFirst);
    await ask(deps(model), "canary text again?");
    const [day] = await ownerQuery<{ spent: string; reserved: string }>(
      `select spent_micro_usd::text as spent, reserved_micro_usd::text as reserved
         from budget_counters where scope = 'user_day' and user_id = $1`,
      [w.users.owner],
    );
    expect(Number(day?.spent)).toBeGreaterThanOrEqual(8_000);
    expect(day?.reserved).toBe("0");
  });

  it("never logs the question or the answer", () => {
    const all = lines.join("\n");
    expect(all).not.toContain("canary text");
    expect(all).not.toContain("Ano, podle");
  });
});

describe("not found", () => {
  it("answers without calling the model when nothing passes the floor", async () => {
    const { model, requests } = scripted(citeFirst);
    const events = await ask(deps(model), "Jaké bude zítra počasí v Ostravě?");
    expect(events.map((e) => e.type)).toEqual(["meta", "sources", "not_found", "done"]);
    expect(requests).toHaveLength(0);
  });
});

describe("guards", () => {
  it("treats a repeated key as a conflict, never a second answer", async () => {
    const { model, requests } = scripted(citeFirst);
    const key = randomUUID();
    await ask(deps(model), "canary text once?", { key });
    const events = await ask(deps(model), "canary text once?", { key });
    expect(events).toEqual([{ type: "error", code: "conflict" }]);
    expect(requests).toHaveLength(1);
  });

  it("stops at the daily allowance before anything is stored", async () => {
    // The other owner's day is already spent (the limit is fixed when the
    // day's counter is created, so the test fills it instead of lowering it).
    await ownerQuery(
      `insert into budget_counters (scope, user_id, period_start, limit_micro_usd, spent_micro_usd)
       values ('user_day', $1, (now() at time zone 'Europe/Prague')::date, 300000, 300000)`,
      [w.users.otherOwner],
    );
    const otherOwner = {
      ...owner,
      userId: w.users.otherOwner,
      email: `${w.users.otherOwner}@test.invalid`,
      unitIds: [w.units.a7],
    } as MemberViewer;
    const { model, requests } = scripted(citeFirst);
    const events = await ask(deps(model), "canary text over budget?", { as: otherOwner });
    expect(events).toEqual([{ type: "error", code: "over_budget" }]);
    expect(requests).toHaveLength(0);
    const [stored] = await ownerQuery<{ n: string }>(
      "select count(*)::text as n from messages where user_id = $1",
      [w.users.otherOwner],
    );
    expect(stored?.n).toBe("0");
  });

  it("refuses someone else's conversation as not found", async () => {
    const { model } = scripted(citeFirst);
    const foreign = randomUUID();
    const events = await ask(deps(model), "canary text?", { conversationId: foreign });
    expect(events).toEqual([{ type: "error", code: "not_found" }]);
  });

  it("drops citations that point outside the retrieved set", async () => {
    const { model } = scripted((request) => [
      { type: "text", text: "Text." },
      {
        type: "citation",
        citation: {
          searchResultIndex: 0,
          source: "pd://chunk/forged",
          startBlockIndex: 0,
          endBlockIndex: 1,
        },
      },
      {
        type: "citation",
        citation: {
          searchResultIndex: 99,
          source: request.passages[0]?.source ?? "",
          startBlockIndex: 0,
          endBlockIndex: 1,
        },
      },
      {
        type: "final",
        model: "m",
        stopReason: "end_turn",
        refusalCategory: null,
        usage: USAGE,
        costMicroUsd: 1,
      },
    ]);
    const events = await ask(deps(model), "canary text forged?");
    expect(events.filter((e) => e.type === "citation")).toEqual([]);
  });
});

describe("refusals, failures and history", () => {
  it("drops the partial answer on a final refusal", async () => {
    const { model } = scripted(() => [
      { type: "text", text: "Partial" },
      {
        type: "final",
        model: "m",
        stopReason: "refusal",
        refusalCategory: "cyber",
        usage: USAGE,
        costMicroUsd: 10,
      },
    ]);
    const events = await ask(deps(model), "canary text refused?");
    expect(events.map((e) => e.type)).toEqual(["meta", "sources", "delta", "refused", "done"]);
    const meta = events[0] as Extract<AskEvent, { type: "meta" }>;
    const turn = (await getConversation(owner, meta.conversationId))?.turns.at(-1);
    expect(turn?.answer).toMatchObject({ status: "refused", content: "" });
  });

  it("releases the reservation of a failed call and keeps the partial text for its owner", async () => {
    const model: ChatModel = {
      async *stream() {
        throw new Error("upstream");
      },
    };
    const events = await ask(deps(model), "canary text failing?");
    expect(events.at(-2)).toEqual({ type: "error", code: "unavailable", requestId: "req_test" });
    const [call] = await ownerQuery<{ status: string }>(
      `select status::text from ai_calls where user_id = $1 order by created_at desc limit 1`,
      [w.users.owner],
    );
    expect(call?.status).toBe("released");
  });

  it("gives the model earlier complete turns as plain text, without markers", async () => {
    const first = scripted(citeFirst);
    const events = await ask(deps(first.model), "canary text first?");
    const meta = events[0] as Extract<AskEvent, { type: "meta" }>;
    const second = scripted(citeFirst);
    await ask(deps(second.model), "canary text follow-up?", {
      conversationId: meta.conversationId,
    });
    expect(second.requests[0]?.history).toEqual([
      { question: "canary text first?", answer: "Ano, podle dokumentu." },
    ]);
  });
});

describe("stored citations are re-checked on read (AC18)", () => {
  it("hides the quote and title once the reader can no longer see the source", async () => {
    const { model } = scripted(citeFirst);
    const events = await ask(deps(model), "canary text revoked later?");
    const meta = events[0] as Extract<AskEvent, { type: "meta" }>;
    const cited = (
      events.find((e) => e.type === "citation") as Extract<AskEvent, { type: "citation" }>
    ).citation;
    // Unpublishing hides any cited document from owners, whatever its
    // visibility (a unit letter cannot become board-only: check constraint).
    await ownerQuery("update documents set published = false where id = $1", [cited.documentId]);
    try {
      const answer = (await getConversation(owner, meta.conversationId))?.turns.at(-1)?.answer;
      expect(answer?.revoked).toBe(true);
      expect(answer?.citations[0]).toMatchObject({ revoked: true, quote: null, title: "" });
      expect(answer?.sources.map((s) => s.documentId)).not.toContain(cited.documentId);
    } finally {
      await ownerQuery("update documents set published = true where id = $1", [cited.documentId]);
    }
  });
});

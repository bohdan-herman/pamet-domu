// Security review C1 / H1 (LLM10, threat model AC7): replaying an
// idempotency key must never buy a model call outside the budget.
// C1: the board member repeats a drafted reply's key after it settled.
// H1: another member asks with someone else's chat key.
// Each replay is refused before the model is called, and no counter moves.
// Re-check N1: a draft stopped mid-stream is charged its estimate.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DRAFT_SETTINGS } from "@/server/ai/models";
import type { BoardViewer } from "@/server/auth/guards";
import type { ChatModel } from "@/server/chat/model";
import { createRequest } from "@/server/dal/requests";
import { runChat } from "@/server/chat/stream";
import { runDraft } from "@/server/inbox/draft-reply";
import type { AskEvent } from "@/lib/ask";
import type { DraftEvent } from "@/lib/inbox";
import { asUser, ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";
import { addDocument, chatDepsFor, memberOf, obedientModel } from "./support";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const QUESTION = "Kdy se platí příspěvky do fondu oprav?";

let w: World;
let requestId: string;

beforeAll(async () => {
  w = await createWorld();
  await addDocument(w, {
    title: "Stanovy",
    visibility: "owners",
    heading: "Příspěvky do fondu oprav",
    text: "Příspěvky do fondu oprav se platí měsíčně do 20. dne v měsíci.",
  });
  const created = await createRequest(memberOf(w, "owner"), {
    subject: "Fond oprav",
    category: "question",
    body: QUESTION,
    idempotencyKey: randomUUID(),
  });
  if (!created.ok) throw new Error(created.code);
  requestId = created.requestId;
});

/** Everything the budget counts: reservations and spend of every scope. */
const ledger = () =>
  ownerQuery<{ calls: string; counters: string }>(
    `select (select count(*) from ai_calls)::text as calls,
            (select coalesce(sum(spent_micro_usd + reserved_micro_usd), 0)
               from budget_counters)::text as counters`,
  );

async function draft(idempotencyKey: string) {
  const { model, requests } = obedientModel();
  const events: DraftEvent[] = [];
  for await (const event of runDraft(
    chatDepsFor(model),
    memberOf(w, "board") as BoardViewer,
    { requestId, idempotencyKey, locale: "cs", includeHidden: false },
    new AbortController().signal,
  )) {
    events.push(event);
  }
  return { events, calls: requests.length };
}

async function ask(persona: "owner" | "otherOwner", idempotencyKey: string) {
  const { model, requests } = obedientModel();
  const events: AskEvent[] = [];
  for await (const event of runChat(
    chatDepsFor(model),
    memberOf(w, persona),
    { conversationId: null, question: QUESTION, idempotencyKey, locale: "cs" },
    new AbortController().signal,
  )) {
    events.push(event);
  }
  return { events, calls: requests.length };
}

describe("C1: a drafted reply's key replayed after it settled", () => {
  it("drafts once, then refuses the same key without calling the model", async () => {
    const key = randomUUID();
    const first = await draft(key);
    expect(first.calls).toBe(1);
    expect(first.events.at(-1)).toEqual({ type: "done" });

    const before = await ledger();
    for (let i = 0; i < 3; i++) {
      const replay = await draft(key);
      expect(replay.calls).toBe(0);
      expect(replay.events).toContainEqual({ type: "error", code: "conflict" });
    }
    expect(await ledger()).toEqual(before);
  });
});

describe("H1: someone else's chat key", () => {
  it("is namespaced per user, so another member's turn reserves and pays for itself", async () => {
    const key = randomUUID();
    const mine = await ask("owner", key);
    expect(mine.calls).toBe(1);
    const theirs = await ask("otherOwner", key);
    expect(theirs.calls).toBe(1);
    const rows = await ownerQuery<{ user_id: string }>(
      "select user_id::text from ai_calls where idempotency_key like $1 order by created_at",
      [`chat:%:${key}`],
    );
    expect(rows.map((r) => r.user_id)).toEqual([w.users.owner, w.users.otherOwner]);
  });

  it("refuses the other member's full ledger key at the database, before any model call", async () => {
    const key = randomUUID();
    await ask("owner", key);
    const before = await ledger();
    await expect(
      asUser(w.users.otherOwner, (c) =>
        c.query(
          `select app.try_reserve_ai_budget($1, 'chat', 'm', 'chat.v1', 1000, $2,
             100000000, 100000000, 1000000000)`,
          [w.buildingA, `chat:${w.users.owner}:${key}`],
        ),
      ),
    ).rejects.toMatchObject({ code: "P0001", hint: "conflict" });
    expect(await ledger()).toEqual(before);
  });

  it("refuses a repeated question key of the same member as a conflict", async () => {
    const key = randomUUID();
    expect((await ask("owner", key)).calls).toBe(1);
    const replay = await ask("owner", key);
    expect(replay.calls).toBe(0);
    expect(replay.events).toContainEqual(
      expect.objectContaining({ type: "error", code: "conflict" }),
    );
  });
});

describe("N1: a drafted reply stopped mid-stream", () => {
  it("is charged the reservation's estimate, never released at 0", async () => {
    const key = randomUUID();
    const controller = new AbortController();
    const model: ChatModel = {
      async *stream(_request, signal) {
        yield { type: "text", text: "Dobrý den, " };
        // Like the SDK: the stream throws once the signal aborts.
        await new Promise((_resolve, reject) => {
          if (signal.aborted) reject(new Error("AbortError"));
          signal.addEventListener("abort", () => reject(new Error("AbortError")));
        });
      },
    };
    const spent = async () =>
      Number(
        (
          await ownerQuery<{ spent: string }>(
            `select spent_micro_usd::text as spent from budget_counters
              where scope = 'building_month' and building_id = $1
                and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`,
            [w.buildingA],
          )
        )[0]?.spent ?? 0,
      );
    const before = await spent();
    const events: DraftEvent[] = [];
    for await (const event of runDraft(
      chatDepsFor(model),
      memberOf(w, "board") as BoardViewer,
      { requestId, idempotencyKey: key, locale: "cs", includeHidden: false },
      controller.signal,
    )) {
      events.push(event);
      if (event.type === "delta") controller.abort();
    }
    expect(events.at(-1)).toEqual({ type: "done" });
    const [call] = await ownerQuery<{ status: string; cost: string; stop: string }>(
      `select status::text, cost_micro_usd::text as cost, stop_reason as stop from ai_calls
        where idempotency_key = $1`,
      [`draft:${w.users.board}:${key}`],
    );
    expect(call).toEqual({
      status: "settled",
      cost: String(DRAFT_SETTINGS.estimateMicroUsd),
      stop: "aborted",
    });
    expect(await spent()).toBe(before + DRAFT_SETTINGS.estimateMicroUsd);
  });
});

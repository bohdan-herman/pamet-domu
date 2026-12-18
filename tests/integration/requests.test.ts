// Requests against real Postgres (M3.10, M5.1–M5.3): the request from Ask
// carries the asker's own question and her edited message, never the
// answer or the conversation; the same key creates one request; someone
// else's question is not found; the answer link opens only for the author.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRequest, getRequestThread, requestsFromQuestions } from "@/server/dal/requests";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const member = (persona: "owner" | "otherOwner" | "board") => ({
  userId: w.users[persona],
  buildingId: w.buildingA,
  membershipId: randomUUID(),
  role: persona === "board" ? ("board" as const) : ("owner" as const),
  unitIds: persona === "owner" ? [w.units.a12] : [],
});

const escalation = (answerLink: boolean) => ({
  subject: "Question?",
  category: "question" as const,
  body: "Question?\n\n(Odesláno z Paměti domu; dokumenty na otázku neodpověděly.)",
  idempotencyKey: randomUUID(),
  fromQuestion: { questionId: w.messages.question, answerLink },
});

describe("createRequest from Ask", () => {
  it("opens a request with the question and the message, never the answer", async () => {
    const result = await createRequest(member("owner"), escalation(false));
    if (!result.ok) throw new Error(result.code);
    const [request] = await ownerQuery<{
      subject: string;
      status: string;
      author_id: string;
      origin_question: string;
      answer_link: boolean;
    }>(
      "select subject, status::text, author_id, origin_question, answer_link from requests where id = $1",
      [result.requestId],
    );
    expect(request).toEqual({
      subject: "Question?",
      status: "open",
      author_id: w.users.owner,
      origin_question: "Question?",
      answer_link: false,
    });
    const bodies = await ownerQuery<{ body: string; is_board_reply: boolean }>(
      "select body, is_board_reply from request_messages where request_id = $1",
      [result.requestId],
    );
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.is_board_reply).toBe(false);
    expect(bodies[0]?.body).not.toContain("Answer.");
  });

  it("creates one request for a repeated key", async () => {
    const input = escalation(false);
    const [a, b] = await Promise.all([
      createRequest(member("owner"), input),
      createRequest(member("owner"), input),
    ]);
    expect(a).toEqual(b);
    const [count] = await ownerQuery<{ n: string }>(
      "select count(*)::text as n from requests where idempotency_key = $1",
      [input.idempotencyKey],
    );
    expect(count?.n).toBe("1");
  });

  it("does not find someone else's question", async () => {
    for (const persona of ["otherOwner", "board"] as const) {
      expect(await createRequest(member(persona), escalation(false))).toEqual({
        ok: false,
        code: "not_found",
      });
    }
  });

  it("links the answer for its author only, and only when she chose to", async () => {
    const linked = await createRequest(member("owner"), escalation(true));
    const unlinked = await createRequest(member("owner"), escalation(false));
    if (!linked.ok || !unlinked.ok) throw new Error("not created");

    const own = await getRequestThread(member("owner"), linked.requestId);
    expect(own?.answerConversationId).toBe(w.conversation);
    expect(own?.originQuestion).toBe("Question?");
    const board = await getRequestThread(member("board"), linked.requestId);
    expect(board?.answerConversationId).toBeNull();
    expect(board?.originQuestion).toBe("Question?");
    expect(
      (await getRequestThread(member("owner"), unlinked.requestId))?.answerConversationId,
    ).toBeNull();
    expect(await getRequestThread(member("otherOwner"), linked.requestId)).toBeNull();
  });

  it("tells the asker which of her questions she already sent", async () => {
    const sent = await requestsFromQuestions(member("owner"), [w.messages.question]);
    expect(sent.get(w.messages.question)?.requestId).toEqual(expect.any(String));
    expect((await requestsFromQuestions(member("otherOwner"), [w.messages.question])).size).toBe(0);
  });
});

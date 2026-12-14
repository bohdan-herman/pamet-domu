// M3.10 "Ask the board" against real Postgres: the request carries the
// asker's own question and nothing else of the conversation, the same key
// creates one request, and someone else's question is not found.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRequestFromQuestion } from "@/server/dal/requests";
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

describe("createRequestFromQuestion", () => {
  it("opens a request with the question and the note, never the answer", async () => {
    const key = randomUUID();
    const result = await createRequestFromQuestion(member("owner"), {
      questionId: w.messages.question,
      idempotencyKey: key,
      note: "Odesláno z Paměti domu.",
    });
    if (!result.ok) throw new Error(result.code);
    const [request] = await ownerQuery<{ subject: string; status: string; author_id: string }>(
      "select subject, status::text, author_id from requests where id = $1",
      [result.requestId],
    );
    expect(request).toEqual({ subject: "Question?", status: "open", author_id: w.users.owner });
    const bodies = await ownerQuery<{ body: string; is_board_reply: boolean }>(
      "select body, is_board_reply from request_messages where request_id = $1",
      [result.requestId],
    );
    expect(bodies).toEqual([
      { body: "Question?\n\nOdesláno z Paměti domu.", is_board_reply: false },
    ]);
    expect(bodies[0]?.body).not.toContain("Answer.");
  });

  it("creates one request for a repeated key", async () => {
    const input = { questionId: w.messages.question, idempotencyKey: randomUUID(), note: "n" };
    const [a, b] = await Promise.all([
      createRequestFromQuestion(member("owner"), input),
      createRequestFromQuestion(member("owner"), input),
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
      expect(
        await createRequestFromQuestion(member(persona), {
          questionId: w.messages.question,
          idempotencyKey: randomUUID(),
          note: "n",
        }),
      ).toEqual({ ok: false, code: "not_found" });
    }
  });
});

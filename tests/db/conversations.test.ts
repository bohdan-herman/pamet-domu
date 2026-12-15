// The ask migration (M3) proven as app_user with signed contexts:
// conversations are private to their user (the board cannot read owners'
// chats, ADR 0004 § 6), an answer can only point at its author's own ledger
// row, requests reach their author and the board and nobody else, a board
// reply cannot be forged, the visibility trigger flags answers whose
// sources narrowed (AC18), and app.try_reserve_ai_budget refuses without a
// partial reservation.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, ownerQuery } from "../support/db";
import { createWorld, type Persona, type World } from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const count = async (persona: Persona, sql: string, params: unknown[]) =>
  (await asUser(w.users[persona], (c) => c.query(sql, params))).rowCount ?? 0;

describe("conversations and messages are private to their user", () => {
  const readers: Record<Persona, number> = {
    owner: 1,
    board: 0, // the board of the same building
    otherOwner: 0,
    revoked: 0,
    otherBoard: 0,
    outsider: 0,
  };
  for (const [persona, expected] of Object.entries(readers) as [Persona, number][]) {
    it(`${persona} sees ${expected} of the owner's conversation and answer`, async () => {
      expect(await count(persona, "select 1 from conversations where id = $1", [w.conversation])).toBe(expected);
      expect(await count(persona, "select 1 from messages where id = $1", [w.messages.answer])).toBe(expected);
    });
  }

  it("a removed member loses her history with her membership", async () => {
    const conversation = randomUUID();
    await ownerQuery(
      `insert into conversations (id, building_id, user_id, title) values ($1, $2, $3, 'x')`,
      [conversation, w.buildingA, w.users.revoked],
    );
    expect(await count("revoked", "select 1 from conversations where id = $1", [conversation])).toBe(0);
  });

  it("refuses an answer that points at someone else's ledger row", async () => {
    const insert = asUser(w.users.owner, (c) =>
      c.query(
        `insert into messages (conversation_id, building_id, user_id, role, content, ai_call_id)
         values ($1, $2, $3, 'assistant', 'x', $4)`,
        [w.conversation, w.buildingA, w.users.owner, w.aiCall],
      ),
    );
    await expect(insert).rejects.toThrow(/row-level security/);
  });

  it("refuses a message moved into another building", async () => {
    const insert = asUser(w.users.owner, (c) =>
      c.query(
        `insert into messages (conversation_id, building_id, user_id, role, content)
         values ($1, $2, $3, 'user', 'x')`,
        [w.conversation, w.buildingB, w.users.owner],
      ),
    );
    await expect(insert).rejects.toThrow();
  });
});

describe("requests reach their author and the board", () => {
  it("lets the board read the owner's request, not another owner", async () => {
    expect(await count("board", "select 1 from requests where id = $1", [w.request])).toBe(1);
    expect(await count("owner", "select 1 from requests where id = $1", [w.request])).toBe(1);
    expect(await count("otherOwner", "select 1 from requests where id = $1", [w.request])).toBe(0);
    expect(await count("otherBoard", "select 1 from request_messages where id = $1", [w.requestMessage])).toBe(0);
  });

  it("cannot forge a board reply or an AI draft", async () => {
    const forged = (persona: Persona, isBoardReply: boolean) =>
      asUser(w.users[persona], (c) =>
        c.query(
          `insert into request_messages (request_id, building_id, author_id, body, is_board_reply)
           values ($1, $2, $3, 'x', $4)`,
          [w.request, w.buildingA, w.users[persona], isBoardReply],
        ),
      );
    await expect(forged("owner", true)).rejects.toThrow(/row-level security/);
    await expect(forged("board", false)).rejects.toThrow(/row-level security/);
    // Since M5 the board may store `ai_drafted`; the policy keeps owners from claiming it.
    await expect(
      asUser(w.users.owner, (c) =>
        c.query(
          `insert into request_messages (request_id, building_id, author_id, body, ai_drafted)
           values ($1, $2, $3, 'x', true)`,
          [w.request, w.buildingA, w.users.owner],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("opens a request only as its author, and only open", async () => {
    const open = (author: string, status: string) =>
      asUser(w.users.owner, (c) =>
        c.query(
          `insert into requests (building_id, author_id, subject, status, idempotency_key)
           values ($1, $2, 'x', $3::request_status, $4)`,
          [w.buildingA, author, status, randomUUID()],
        ),
      );
    await expect(open(w.users.otherOwner, "open")).rejects.toThrow(/row-level security/);
    await expect(open(w.users.owner, "closed")).rejects.toThrow(/row-level security/);
    await expect(open(w.users.owner, "open")).resolves.toBeDefined();
  });
});

describe("answers whose sources narrow are flagged (AC18)", () => {
  // A world of its own: the trigger changes the shared documents.
  let v: World;
  beforeAll(async () => {
    v = await createWorld();
  });
  const revoked = async () =>
    (
      await ownerQuery<{ citations_revoked: boolean }>(
        "select citations_revoked from messages where id = $1",
        [v.messages.answer],
      )
    )[0]?.citations_revoked;

  it("leaves the flag alone when nothing about the audience changes", async () => {
    await ownerQuery("update documents set title = 'Renamed' where id = $1", [v.documents.owners]);
    expect(await revoked()).toBe(false);
  });

  it("flags the answer when a cited document becomes board-only", async () => {
    await asUser(v.users.board, (c) =>
      c.query("update documents set visibility = 'board' where id = $1", [v.documents.owners]),
    );
    expect(await revoked()).toBe(true);
    // The owner can no longer read the cited chunk, so the quote is hidden on read.
    expect(
      (await asUser(v.users.owner, (c) => c.query("select 1 from chunks where id = $1", [v.chunks.owners])))
        .rowCount,
    ).toBe(0);
  });

  it("flags answers citing a deleted document", async () => {
    const other = await createWorld();
    await ownerQuery("update documents set deleted_at = now() where id = $1", [other.documents.owners]);
    const [row] = await ownerQuery<{ citations_revoked: boolean }>(
      "select citations_revoked from messages where id = $1",
      [other.messages.answer],
    );
    expect(row?.citations_revoked).toBe(true);
  });
});

describe("app.try_reserve_ai_budget", () => {
  const reserve = (persona: Persona, est: number, userDayLimit: number) =>
    asUser(w.users[persona], (c) =>
      c.query<{ id: string | null }>(
        `select app.try_reserve_ai_budget($1, 'chat', 'claude-opus-5-5', 'chat.v1', $2, $3,
           $4, 2000000, 5000000)::text as id`,
        [w.buildingA, est, `test:${randomUUID()}`, userDayLimit],
      ),
    ).then((r) => r.rows[0]?.id ?? null);

  it("returns a reservation within the limits", async () => {
    expect(await reserve("otherOwner", 50_000, 300_000)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("returns null over the daily allowance and reserves nothing anywhere", async () => {
    const before = await ownerQuery<{ reserved: string }>(
      `select coalesce(sum(reserved_micro_usd), 0)::text as reserved from budget_counters
        where building_id = $1 or user_id = $2`,
      [w.buildingA, w.users.owner],
    );
    expect(await reserve("owner", 400_000, 300_000)).toBeNull();
    const after = await ownerQuery<{ reserved: string }>(
      `select coalesce(sum(reserved_micro_usd), 0)::text as reserved from budget_counters
        where building_id = $1 or user_id = $2`,
      [w.buildingA, w.users.owner],
    );
    expect(after).toEqual(before);
  });

  it("still refuses a building the caller does not belong to", async () => {
    await expect(reserve("outsider", 1, 300_000)).rejects.toThrow(/not a member/);
  });
});

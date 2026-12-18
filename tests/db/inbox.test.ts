// The inbox migration (M5.1) proven as app_user with signed contexts:
// owners never see each other's requests (US-13, AC4), a board reply is
// labelled as one and only the board may mark it AI-drafted, the status is
// the board's, the triggers keep activity, read state and author names, and
// an assignee must be an active board member (threat TB1 I/T).
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, ownerQuery } from "../support/db";
import { createWorld, type Persona, type World } from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const isRefused = (error: unknown) => (error as { code?: string }).code === "42501";

async function attempt(persona: Persona, sql: string, params: unknown[]): Promise<boolean> {
  try {
    const { rowCount } = await asUser(w.users[persona], (c) => c.query(sql, params));
    return (rowCount ?? 0) > 0;
  } catch (error) {
    if (isRefused(error)) return false;
    throw error;
  }
}

async function newRequest(author: Persona): Promise<string> {
  const id = randomUUID();
  await asUser(w.users[author], async (c) => {
    await c.query(
      `insert into requests (id, building_id, author_id, subject, idempotency_key)
       values ($1, $2, $3, 'Kola ve sklepě', gen_random_uuid())`,
      [id, w.buildingA, w.users[author]],
    );
    await c.query(
      `insert into request_messages (request_id, building_id, author_id, body)
       values ($1, $2, $3, 'Smí nájemník nechat kola v kolárně?')`,
      [id, w.buildingA, w.users[author]],
    );
  });
  return id;
}

describe("who sees a request", () => {
  it("the author and the board, nobody else", async () => {
    const id = await newRequest("otherOwner");
    const seen = async (p: Persona) =>
      (await attempt(p, "select 1 from requests where id = $1", [id])) &&
      (await attempt(p, "select 1 from request_messages where request_id = $1", [id]));
    expect(await seen("otherOwner")).toBe(true);
    expect(await seen("board")).toBe(true);
    for (const p of ["owner", "revoked", "otherBoard", "outsider"] as const) {
      expect(await seen(p)).toBe(false);
    }
  });

  it("an owner cannot reply into someone else's request", async () => {
    const id = await newRequest("otherOwner");
    await expect(
      asUser(w.users.owner, (c) =>
        c.query(
          `insert into request_messages (request_id, building_id, author_id, body)
           values ($1, $2, $3, 'x')`,
          [id, w.buildingA, w.users.owner],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("replies", () => {
  it("an owner cannot sign as the board or claim an AI draft", async () => {
    for (const [board, drafted] of [
      [true, false],
      [false, true],
    ] as const) {
      expect(
        await attempt(
          "owner",
          `insert into request_messages (request_id, building_id, author_id, body,
             is_board_reply, ai_drafted)
           values ($1, $2, $3, 'x', $4, $5)`,
          [w.request, w.buildingA, w.users.owner, board, drafted],
        ),
      ).toBe(false);
    }
  });

  it("the board sends an edited AI draft and the request moves on", async () => {
    const id = await newRequest("owner");
    const [before] = await ownerQuery<{ last_activity_at: Date }>(
      "select last_activity_at from requests where id = $1",
      [id],
    );
    await asUser(w.users.board, async (c) => {
      await c.query(
        `insert into request_messages (request_id, building_id, author_id, body,
           is_board_reply, ai_drafted, ai_edited, created_at)
         values ($1, $2, $3, 'Ano [1].', true, true, true, now() + interval '1 second')`,
        [id, w.buildingA, w.users.board],
      );
      await c.query(`update requests set status = 'answered' where id = $1`, [id]);
    });
    const [after] = await ownerQuery<{ status: string; last_activity_at: Date }>(
      "select status::text, last_activity_at from requests where id = $1",
      [id],
    );
    expect(after?.status).toBe("answered");
    expect(after?.last_activity_at.getTime()).toBeGreaterThan(
      before?.last_activity_at.getTime() ?? 0,
    );
  });

  it("an owner's follow-up reopens an answered or closed request", async () => {
    const id = await newRequest("owner");
    await asUser(w.users.board, (c) =>
      c.query(`update requests set status = 'closed', closed_at = now() where id = $1`, [id]),
    );
    await asUser(w.users.owner, (c) =>
      c.query(
        `insert into request_messages (request_id, building_id, author_id, body)
         values ($1, $2, $3, 'Ještě dotaz.')`,
        [id, w.buildingA, w.users.owner],
      ),
    );
    const [row] = await ownerQuery<{ status: string; closed_at: Date | null }>(
      "select status::text, closed_at from requests where id = $1",
      [id],
    );
    expect(row).toEqual({ status: "open", closed_at: null });
  });

  it("only the board changes the status or the category", async () => {
    const id = await newRequest("owner");
    for (const p of ["owner", "otherOwner", "otherBoard", "outsider"] as const) {
      expect(
        await attempt(p, "update requests set status = 'closed', closed_at = now() where id = $1", [
          id,
        ]),
      ).toBe(false);
    }
    expect(
      await attempt("board", "update requests set category = 'repair' where id = $1", [id]),
    ).toBe(true);
    // A request cannot be moved, renamed or reassigned, even by the board.
    expect(
      await attempt("board", "update requests set author_id = $2 where id = $1", [
        id,
        w.users.board,
      ]),
    ).toBe(false);
  });

  it("closed means closed_at, and back", async () => {
    const id = await newRequest("owner");
    await expect(
      asUser(w.users.board, (c) =>
        c.query("update requests set status = 'closed' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("snapshots and read state", () => {
  it("names come from profiles, whatever the insert says", async () => {
    const id = await newRequest("owner");
    const [request] = await ownerQuery<{ author_name: string; author_units: string }>(
      "select author_name, author_units from requests where id = $1",
      [id],
    );
    expect(request).toEqual({ author_name: "Test owner", author_units: "12" });
    // author_name is granted (Prisma names it on create), but the trigger
    // overwrites whatever the insert says.
    const { rows } = await asUser(w.users.owner, (c) =>
      c.query<{ author_name: string }>(
        `insert into request_messages (request_id, building_id, author_id, body, author_name)
         values ($1, $2, $3, 'x', 'Výbor') returning author_name`,
        [id, w.buildingA, w.users.owner],
      ),
    );
    const [message] = rows;
    expect(message?.author_name).toBe("Test owner");
  });

  it("a message marks the thread read for its sender only", async () => {
    const id = await newRequest("owner");
    const reads = await ownerQuery<{ user_id: string }>(
      "select user_id from request_reads where request_id = $1",
      [id],
    );
    expect(reads.map((r) => r.user_id)).toEqual([w.users.owner]);
  });

  it("read state is private and only on visible requests", async () => {
    const id = await newRequest("otherOwner");
    expect(
      await attempt(
        "owner",
        "insert into request_reads (building_id, request_id, user_id) values ($1, $2, $3)",
        [w.buildingA, id, w.users.owner],
      ),
    ).toBe(false);
    expect(
      await attempt(
        "board",
        "insert into request_reads (building_id, request_id, user_id) values ($1, $2, $3)",
        [w.buildingA, id, w.users.otherOwner],
      ),
    ).toBe(false);
    expect(
      await attempt("board", "select 1 from request_reads where request_id = $1", [id]),
    ).toBe(false);
  });
});

describe("announcements", () => {
  it("every member reads them; outsiders and revoked members do not", async () => {
    for (const p of ["board", "owner", "otherOwner"] as const) {
      expect(await attempt(p, "select 1 from announcements where id = $1", [w.announcement])).toBe(
        true,
      );
    }
    for (const p of ["revoked", "otherBoard", "outsider"] as const) {
      expect(await attempt(p, "select 1 from announcements where id = $1", [w.announcement])).toBe(
        false,
      );
    }
  });

  it("the board publishes in its own name only", async () => {
    expect(
      await attempt(
        "board",
        "insert into announcements (building_id, author_id, title, body) values ($1, $2, 'x', 'x')",
        [w.buildingA, w.users.otherOwner],
      ),
    ).toBe(false);
  });
});

describe("deadline assignees", () => {
  it("must be an active board member of the building", async () => {
    const assign = (userId: string) =>
      attempt("board", "update obligations set assignee_id = $2 where id = $1", [
        w.registers.obligation,
        userId,
      ]);
    expect(await assign(w.users.board)).toBe(true);
    expect(await assign(w.users.owner)).toBe(false);
    expect(await assign(w.users.otherBoard)).toBe(false);
    expect(await attempt("owner", "update obligations set assignee_id = null where id = $1", [
      w.registers.obligation,
    ])).toBe(false);
  });
});

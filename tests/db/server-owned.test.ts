// Security review M3 and L8, proven as app_user with signed contexts: the
// columns the runtime role may name on insert (Prisma names every column
// with a client default) still get the database's values, the MCP call
// counter is the database's own, and a batch item's actor is the member
// who queued it.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, ownerQuery } from "../support/db";
import { createWorld, type World } from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const FUTURE = "2099-01-01T00:00:00Z";
const PAST = "2001-01-01T00:00:00Z";

/** Seconds between a stored timestamp and now (absolute). */
const age = async (table: string, column: string, id: string) => {
  const [row] = await ownerQuery<{ s: number }>(
    `select abs(extract(epoch from now() - ${column}))::int as s from ${table} where id = $1`,
    [id],
  );
  return row?.s;
};

describe("server-owned columns on insert (M3)", () => {
  it("a request cannot be pinned on top of the inbox with a chosen timestamp", async () => {
    const id = randomUUID();
    await asUser(w.users.owner, (c) =>
      c.query(
        `insert into requests (id, building_id, author_id, subject, idempotency_key, created_at,
           last_activity_at)
         values ($1, $2, $3, 'Kola', gen_random_uuid(), $4, $4)`,
        [id, w.buildingA, w.users.owner, FUTURE],
      ),
    );
    expect(await age("requests", "created_at", id)).toBeLessThan(60);
    expect(await age("requests", "last_activity_at", id)).toBeLessThan(60);

    const messageId = await asUser(w.users.owner, (c) =>
      c
        .query<{ id: string }>(
          `insert into request_messages (request_id, building_id, author_id, body, created_at)
           values ($1, $2, $3, 'Smí se?', $4) returning id`,
          [id, w.buildingA, w.users.owner, FUTURE],
        )
        .then((r) => r.rows[0]?.id ?? ""),
    );
    expect(await age("request_messages", "created_at", messageId)).toBeLessThan(60);
    // The activity trigger takes the message's (server) time, not the client's.
    expect(await age("requests", "last_activity_at", id)).toBeLessThan(60);
  });

  it("an answer cannot be stored as 'not revoked' on purpose", async () => {
    const id = await asUser(w.users.owner, (c) =>
      c
        .query<{ id: string }>(
          `insert into messages (conversation_id, building_id, user_id, role, content,
             citations_revoked, created_at)
           values ($1, $2, $3, 'user', 'Otázka?', true, $4) returning id`,
          [w.conversation, w.buildingA, w.users.owner, PAST],
        )
        .then((r) => r.rows[0]?.id ?? ""),
    );
    const [row] = await ownerQuery<{ citations_revoked: boolean }>(
      "select citations_revoked from messages where id = $1",
      [id],
    );
    expect(row?.citations_revoked).toBe(false);
    expect(await age("messages", "created_at", id)).toBeLessThan(60);
  });

  it("an MCP grant starts at zero calls, and the member cannot reset the counter", async () => {
    const id = await asUser(w.users.otherOwner, (c) =>
      c
        .query<{ id: string }>(
          `insert into mcp_connections (building_id, user_id, client_id, client_name, scopes,
             day_calls, created_at)
           values ($1, $2, $3, 'Claude', '{documents:read}', 999, $4) returning id`,
          [w.buildingA, w.users.otherOwner, `client-${randomUUID()}`, PAST],
        )
        .then((r) => r.rows[0]?.id ?? ""),
    );
    const [row] = await ownerQuery<{ day_calls: number }>(
      "select day_calls from mcp_connections where id = $1",
      [id],
    );
    expect(row?.day_calls).toBe(0);
    await expect(
      asUser(w.users.otherOwner, (c) =>
        c.query("update mcp_connections set day_calls = 0 where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("two messages inserted in one transaction keep their order", async () => {
    const ids = await asUser(w.users.owner, async (c) => {
      const insert = (role: string) =>
        c
          .query<{ id: string }>(
            `insert into messages (conversation_id, building_id, user_id, role, content)
             values ($1, $2, $3, $4, 'x') returning id`,
            [w.conversation, w.buildingA, w.users.owner, role],
          )
          .then((r) => r.rows[0]?.id ?? "");
      return [await insert("user"), await insert("assistant")];
    });
    const rows = await ownerQuery<{ id: string }>(
      "select id from messages where id = any($1) order by created_at",
      [ids],
    );
    expect(rows.map((r) => r.id)).toEqual(ids);
  });

  it("the owner (migrations, seeds, the demo clone) keeps the values it gives", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into requests (id, building_id, author_id, subject, idempotency_key, created_at,
         last_activity_at)
       values ($1, $2, $3, 'Seed', gen_random_uuid(), $4, $4)`,
      [id, w.buildingA, w.users.owner, PAST],
    );
    const [row] = await ownerQuery<{ y: number }>(
      "select extract(year from created_at)::int as y from requests where id = $1",
      [id],
    );
    expect(row?.y).toBe(2001);
  });
});

describe("the MCP call counter (M3)", () => {
  it("counts one call on the member's own live connection only", async () => {
    const [connection] = await ownerQuery<{ client_id: string }>(
      "select client_id from mcp_connections where id = $1",
      [w.mcpConnection],
    );
    const count = (userId: string) =>
      asUser(userId, (c) =>
        c.query<{ day_calls: number }>(
          `select day_calls
             from app.count_mcp_call($1, $2, extract(epoch from now())::bigint + 60)`,
          [w.buildingA, connection?.client_id],
        ),
      );
    const first = await count(w.users.owner);
    expect(first.rows[0]?.day_calls).toBeGreaterThanOrEqual(1);
    // Someone else cannot count (or see) the owner's connection.
    const other = await count(w.users.otherOwner);
    expect(other.rows).toEqual([]);
  });
});

describe("batch items (L8)", () => {
  it("must name the inserting board member as their actor", async () => {
    const insert = (actor: string) =>
      asUser(w.users.board, (c) =>
        c.query(
          `insert into batch_items (building_id, document_id, content_version, ai_call_id,
             actor_user_id)
           values ($1, $2, 2, gen_random_uuid(), $3)`,
          [w.buildingA, w.documents.board, actor],
        ),
      );
    await expect(insert(w.users.owner)).rejects.toMatchObject({ code: "42501" });
    await expect(insert(w.users.board)).resolves.toMatchObject({ rowCount: 1 });
  });
});

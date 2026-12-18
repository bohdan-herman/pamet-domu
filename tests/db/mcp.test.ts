// The MCP migration (M6.1, M6.5) proven as app_user with signed contexts:
// connections are private to their member and a renewed grant needs a live
// membership; an assistant's announcement draft is the board's alone until
// published, and a published announcement never changes; an owner's request
// made through an assistant is audited as `mcp`, nothing else an owner does is.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, asUser, ownerQuery } from "../support/db";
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

describe("mcp_connections", () => {
  it("lets a member renew her grant and a former member only revoke it", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into mcp_connections (id, building_id, user_id, client_id, scopes, revoked_at)
       values ($1, $2, $3, 'https://client.test.invalid/meta.json', '{documents:read}', now())`,
      [id, w.buildingA, w.users.revoked],
    );
    const renew = "update mcp_connections set revoked_at = null, granted_at = now() where id = $1";
    expect(await attempt("revoked", renew, [id])).toBe(false);
    await ownerQuery("update mcp_connections set revoked_at = null where id = $1", [id]);
    expect(await attempt("revoked", "update mcp_connections set revoked_at = now() where id = $1", [id])).toBe(true);
  });

  it("refuses a grant without scopes", async () => {
    await expect(
      asUser(w.users.owner, (c) =>
        c.query(
          `insert into mcp_connections (building_id, user_id, client_id, scopes)
           values ($1, $2, 'client-x', '{}')`,
          [w.buildingA, w.users.owner],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("never lets one member read or touch another member's connection", async () => {
    for (const p of ["board", "otherOwner", "otherBoard", "outsider"] as const) {
      expect(await attempt(p, "select 1 from mcp_connections where id = $1", [w.mcpConnection])).toBe(false);
      expect(
        await attempt(p, "update mcp_connections set revoked_at = now() where id = $1", [w.mcpConnection]),
      ).toBe(false);
    }
  });
});

describe("announcement drafts", () => {
  it("are seen by the board only", async () => {
    expect(await attempt("board", "select 1 from announcements where id = $1", [w.announcementDraft])).toBe(true);
    for (const p of ["owner", "otherOwner", "revoked", "otherBoard", "outsider"] as const) {
      expect(await attempt(p, "select 1 from announcements where id = $1", [w.announcementDraft])).toBe(false);
    }
  });

  it("are published by a board member in her own name", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into announcements (id, building_id, author_id, title, body, status)
       values ($1, $2, $3, 'Draft', 'Text', 'draft')`,
      [id, w.buildingA, w.users.board],
    );
    const publish = `update announcements set status = 'published', published_at = now(), author_id = $2
                      where id = $1 and status = 'draft'`;
    expect(await attempt("owner", publish, [id, w.users.owner])).toBe(false);
    expect(await attempt("otherBoard", publish, [id, w.users.otherBoard])).toBe(false);
    expect(await attempt("board", publish, [id, w.users.owner])).toBe(false); // someone else's name
    expect(await attempt("board", publish, [id, w.users.board])).toBe(true);
    const [row] = await ownerQuery<{ status: string; author_name: string }>(
      "select status::text, author_name from announcements where id = $1",
      [id],
    );
    expect(row).toEqual({ status: "published", author_name: "Test board" });
    expect(await attempt("owner", "select 1 from announcements where id = $1", [id])).toBe(true);
  });

  it("may be discarded by the board; a published announcement may not", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into announcements (id, building_id, author_id, title, body, status)
       values ($1, $2, $3, 'Draft', 'Text', 'draft')`,
      [id, w.buildingA, w.users.board],
    );
    expect(await attempt("owner", "delete from announcements where id = $1", [id])).toBe(false);
    expect(await attempt("board", "delete from announcements where id = $1", [id])).toBe(true);
    expect(await attempt("board", "delete from announcements where id = $1", [w.announcement])).toBe(false);
    expect(
      await attempt("board", "update announcements set title = 'x' where id = $1", [w.announcement]),
    ).toBe(false);
  });
});

describe("audit through an assistant", () => {
  const record = (persona: Persona, mcp: string | null, building: string) =>
    asActor(
      mcp ? { k: "user", uid: w.users[persona], mcp } : { k: "user", uid: w.users[persona] },
      (c) =>
        c.query(
          `select app.audit($1::uuid, 'request.create', 'request', $2::uuid, '{"via":"mcp"}'::jsonb)`,
          [building, randomUUID()],
        ),
    );

  it("records an owner's request made through MCP as actor_kind mcp", async () => {
    await record("owner", w.mcpConnection, w.buildingA);
    const [row] = await ownerQuery<{ actor_kind: string; actor_user_id: string }>(
      `select actor_kind::text, actor_user_id from audit_log
        where building_id = $1 and action = 'request.create' order by created_at desc limit 1`,
      [w.buildingA],
    );
    expect(row).toEqual({ actor_kind: "mcp", actor_user_id: w.users.owner });
  });

  it("refuses the same entry without MCP, in a foreign building, or for another action", async () => {
    await expect(record("owner", null, w.buildingA)).rejects.toMatchObject({ code: "42501" });
    await expect(record("owner", w.mcpConnection, w.buildingB)).rejects.toMatchObject({ code: "42501" });
    await expect(
      asActor({ k: "user", uid: w.users.owner, mcp: w.mcpConnection }, (c) =>
        c.query(
          `select app.audit($1::uuid, 'member.revoke', 'membership', $2::uuid, '{}'::jsonb)`,
          [w.buildingA, w.memberships.otherOwner],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

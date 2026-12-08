// The domain functions and triggers of the buildings migration (US-01–03,
// AC16): what RLS alone cannot express, proven as app_user with signed
// contexts, the way the Worker calls them.
import { createHash, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, asUser, ownerQuery } from "../support/db";
import { createWorld, type World } from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const sha256 = (code: string) => createHash("sha256").update(code).digest("hex");
let codeCounter = 0;
const newCode = () => `TEST-${String(++codeCounter).padStart(4, "2")}-${randomUUID().slice(0, 4).toUpperCase()}`;

async function addInvite(options: {
  code: string;
  role?: "owner" | "board";
  unitId?: string | null;
  maxUses?: number;
  usedCount?: number;
  revoked?: boolean;
}) {
  const [row] = await ownerQuery<{ id: string }>(
    `insert into invites (building_id, unit_id, role, code_hash, expires_at, max_uses, used_count, revoked_at, created_by_id)
     values ($1, $2, $3, $4, now() + interval '7 days', $5, $6, case when $7 then now() end, $8) returning id`,
    [w.buildingA, options.unitId === undefined ? w.units.a7 : options.unitId, options.role ?? "owner",
      sha256(options.code), options.maxUses ?? 1, options.usedCount ?? 0, options.revoked ?? false,
      w.users.board],
  );
  return row?.id ?? "";
}

async function newUser(): Promise<string> {
  const id = randomUUID();
  await ownerQuery(`insert into auth_users (id, name, email) values ($1, 'New Person', $2)`, [id, `${id}@test.invalid`]);
  return id;
}

describe("profiles", () => {
  it("are created and kept in step by the trigger on auth_users", async () => {
    const id = await newUser();
    expect(await ownerQuery(`select display_name, email from profiles where id = $1`, [id])).toEqual([
      { display_name: "New Person", email: `${id}@test.invalid` },
    ]);
    await ownerQuery(`update auth_users set name = '  ', email = $2 where id = $1`, [id, `x-${id}@test.invalid`]);
    expect(await ownerQuery(`select display_name, email from profiles where id = $1`, [id])).toEqual([
      { display_name: `x-${id}`, email: `x-${id}@test.invalid` },
    ]);
  });
});

describe("app.create_building", () => {
  it("creates the building with the caller as its only board member, audited", async () => {
    const user = await newUser();
    const id = await asUser(user, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select app.create_building('  Dům U Tří lip ', 'Lipová 3', 'Brno', '60200') as id`,
      );
      return rows[0]?.id;
    });
    expect(await ownerQuery(`select name, city, created_by_id from buildings where id = $1`, [id])).toEqual([
      { name: "Dům U Tří lip", city: "Brno", created_by_id: user },
    ]);
    expect(await ownerQuery(`select user_id, role, status from memberships where building_id = $1`, [id])).toEqual([
      { user_id: user, role: "board", status: "active" },
    ]);
    expect(
      await ownerQuery(`select actor_user_id, actor_kind, action, request_id from audit_log where building_id = $1`, [id]),
    ).toEqual([{ actor_user_id: user, actor_kind: "user", action: "building.create", request_id: "test" }]);
  });

  it("refuses a caller without a user context", async () => {
    await expect(asActor(null, (c) => c.query(`select app.create_building('x')`))).rejects.toMatchObject({
      code: "28000",
    });
    await expect(
      asActor({ k: "job", job: "x" }, (c) => c.query(`select app.create_building('x')`)),
    ).rejects.toMatchObject({ code: "28000" });
  });

  it("rejects an empty name", async () => {
    await expect(asUser(await newUser(), (c) => c.query(`select app.create_building('   ')`))).rejects.toMatchObject({
      code: "23514",
    });
  });
});

describe("app.invite_preview", () => {
  it("tells a code holder the building, unit and state, and nothing for unknown codes", async () => {
    const valid = newCode();
    const expired = newCode();
    const used = newCode();
    const revoked = newCode();
    await addInvite({ code: valid });
    await ownerQuery(
      `insert into invites (building_id, role, code_hash, expires_at, created_at, created_by_id)
       values ($1, 'owner', $2, now() - interval '1 day', now() - interval '2 days', $3)`,
      [w.buildingA, sha256(expired), w.users.board],
    );
    await addInvite({ code: used, usedCount: 1 });
    await addInvite({ code: revoked, revoked: true });

    const preview = (code: string) =>
      asActor({ k: "job", job: "invite-preview" }, (c) =>
        c.query(`select building_name, unit_label, role, state from app.invite_preview($1)`, [code]),
      ).then((r) => r.rows);

    expect(await preview(valid)).toEqual([{ building_name: "A", unit_label: "7", role: "owner", state: "valid" }]);
    expect((await preview(expired))[0]?.state).toBe("expired");
    expect((await preview(used))[0]?.state).toBe("used");
    expect((await preview(revoked))[0]?.state).toBe("revoked");
    expect(await preview("NOPE-NOPE-NOPE")).toEqual([]);
  });

  it("needs a signed context", async () => {
    await expect(asActor(null, (c) => c.query(`select * from app.invite_preview('X')`))).rejects.toMatchObject({
      code: "28000",
    });
  });
});

describe("app.redeem_invite", () => {
  it("makes the caller an owner of the invite's unit, once", async () => {
    const code = newCode();
    const invite = await addInvite({ code });
    const user = await newUser();

    const building = await asUser(user, (c) =>
      c.query<{ id: string }>(`select app.redeem_invite($1) as id`, [code]).then((r) => r.rows[0]?.id),
    );
    expect(building).toBe(w.buildingA);
    expect(
      await ownerQuery(
        `select m.role, m.status, uo.unit_id from memberships m
           join unit_owners uo on uo.membership_id = m.id where m.user_id = $1`,
        [user],
      ),
    ).toEqual([{ role: "owner", status: "active", unit_id: w.units.a7 }]);
    expect(await ownerQuery(`select used_count from invites where id = $1`, [invite])).toEqual([{ used_count: 1 }]);
    expect(
      await ownerQuery(`select action, actor_user_id from audit_log where target_id = $1`, [invite]),
    ).toEqual([{ action: "invite.redeem", actor_user_id: user }]);

    // used up: a second person gets the same generic error
    await expect(
      asUser(await newUser(), (c) => c.query(`select app.redeem_invite($1)`, [code])),
    ).rejects.toMatchObject({ code: "P0001", message: "invalid invite" });
  });

  it.each([
    ["an unknown code", {}],
    ["an expired invite", { expired: true }],
    ["a revoked invite", { revoked: true }],
  ])("refuses %s with the same error", async (_, options: { expired?: boolean; revoked?: boolean }) => {
    const code = newCode();
    if (options.revoked) await addInvite({ code, revoked: true });
    if (options.expired) {
      await ownerQuery(
        `insert into invites (building_id, role, code_hash, expires_at, created_at, created_by_id)
         values ($1, 'owner', $2, now() - interval '1 minute', now() - interval '1 day', $3)`,
        [w.buildingA, sha256(code), w.users.board],
      );
    }
    await expect(
      asUser(await newUser(), (c) => c.query(`select app.redeem_invite($1)`, [code])),
    ).rejects.toMatchObject({ code: "P0001", message: "invalid invite" });
  });

  it("keeps an active board member on the board and brings a revoked member back", async () => {
    const forBoard = newCode();
    await addInvite({ code: forBoard, maxUses: 2 });
    await asUser(w.users.board, (c) => c.query(`select app.redeem_invite($1)`, [forBoard]));
    expect(await ownerQuery(`select role from memberships where id = $1`, [w.memberships.board])).toEqual([
      { role: "board" },
    ]);

    await asUser(w.users.revoked, (c) => c.query(`select app.redeem_invite($1)`, [forBoard]));
    expect(
      await ownerQuery(`select role, status, revoked_at from memberships where id = $1`, [w.memberships.revoked]),
    ).toEqual([{ role: "owner", status: "active", revoked_at: null }]);
  });

  it("needs a user context", async () => {
    const code = newCode();
    await addInvite({ code });
    await expect(
      asActor({ k: "job", job: "x" }, (c) => c.query(`select app.redeem_invite($1)`, [code])),
    ).rejects.toMatchObject({ code: "28000" });
  });
});

describe("app.audit", () => {
  it("records board actions with the actor from the context, and refuses owners", async () => {
    await asUser(w.users.board, (c) =>
      c.query(`select app.audit($1, 'units.add', 'building', $1, '{"count": 2}')`, [w.buildingA]),
    );
    expect(
      await ownerQuery(
        `select actor_user_id, metadata from audit_log where building_id = $1 and action = 'units.add'`,
        [w.buildingA],
      ),
    ).toEqual([{ actor_user_id: w.users.board, metadata: { count: 2 } }]);

    await expect(
      asUser(w.users.owner, (c) => c.query(`select app.audit($1, 'units.add', null, null)`, [w.buildingA])),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(w.users.otherBoard, (c) => c.query(`select app.audit($1, 'units.add', null, null)`, [w.buildingA])),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("memberships", () => {
  it("never lose their last active board member (AC16)", async () => {
    const user = await newUser();
    const building = await asUser(user, (c) =>
      c.query<{ id: string }>(`select app.create_building('Solo') as id`).then((r) => r.rows[0]?.id),
    );
    const demote = (sql: string) =>
      asUser(user, (c) => c.query(sql, [building, user]));
    await expect(
      demote(`update memberships set role = 'owner' where building_id = $1 and user_id = $2`),
    ).rejects.toMatchObject({ code: "P0001" });
    await expect(
      demote(`update memberships set status = 'revoked', revoked_at = now() where building_id = $1 and user_id = $2`),
    ).rejects.toMatchObject({ code: "P0001" });
  });

  it("let a board member step down while another one stays", async () => {
    const forBoard = newCode();
    await addInvite({ code: forBoard, role: "board", unitId: null });
    const second = await newUser();
    await asUser(second, (c) => c.query(`select app.redeem_invite($1)`, [forBoard]));
    const { rowCount } = await asUser(second, (c) =>
      c.query(`update memberships set role = 'owner' where building_id = $1 and user_id = $2`, [w.buildingA, second]),
    );
    expect(rowCount).toBe(1);
  });

  it("cannot be moved to another building or user (column grants)", async () => {
    for (const column of ["building_id", "user_id"]) {
      await expect(
        asUser(w.users.board, (c) =>
          c.query(`update memberships set ${column} = $1 where id = $2`, [
            column === "building_id" ? w.buildingB : w.users.outsider,
            w.memberships.owner,
          ]),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("invites", () => {
  it("cannot be re-armed or reassigned by the board (column grants)", async () => {
    for (const set of ["used_count = 0", "max_uses = 5", `building_id = '${randomUUID()}'`]) {
      await expect(
        asUser(w.users.board, (c) => c.query(`update invites set ${set} where id = $1`, [w.inviteA])),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("are created only in the caller's own name", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into invites (building_id, role, code_hash, expires_at, created_by_id)
           values ($1, 'owner', $2, now() + interval '1 day', $3)`,
          [w.buildingA, sha256(newCode()), w.users.otherOwner],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("cannot point at a unit of another building (composite key)", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into invites (building_id, unit_id, role, code_hash, expires_at, created_by_id)
           values ($1, $2, 'owner', $3, now() + interval '1 day', $4)`,
          [w.buildingA, w.units.b1, sha256(newCode()), w.users.board],
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
});

describe("units", () => {
  it("cannot be added to a building the caller does not run", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into units (building_id, label, share_numerator, share_denominator) values ($1, 'x', 1, 2)`,
          [w.buildingB],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("store shares as exact fractions no larger than one", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into units (building_id, label, share_numerator, share_denominator) values ($1, 'y', 3, 2)`,
          [w.buildingA],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

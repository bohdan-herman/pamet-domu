// The documents migration (M2.1, M2.5) proven as app_user with signed
// contexts: who sees which documents and their children (threat TB1 I, TB2
// T, the SQL half of T6), the visibility triggers, and the AI budget
// functions (TB4 D: atomic reservation, idempotency, settlement).
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, asUser, ownerQuery } from "../support/db";
import {
  createWorld,
  DOCUMENT_KINDS,
  randomHex,
  type DocumentKind,
  type Persona,
  type World,
} from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const kindsOf = (ids: string[], map: Record<DocumentKind, string>) =>
  DOCUMENT_KINDS.filter((kind) => ids.includes(map[kind])).sort();

async function visible(persona: Persona, table: "documents" | "document_pages" | "chunks") {
  const map = table === "documents" ? w.documents : table === "document_pages" ? w.pages : w.chunks;
  const ids = Object.values(map);
  const rows = await asUser(w.users[persona], (c) =>
    c.query<{ id: string }>(`select id from ${table} where id = any($1::uuid[])`, [ids]),
  );
  return kindsOf(rows.rows.map((r) => r.id), map);
}

describe("visibility predicate V (architecture § 6.1)", () => {
  const expected: Record<Persona, DocumentKind[]> = {
    board: ["board", "owners", "unit12", "unpublished"],
    owner: ["owners", "unit12"], // owns unit 12
    otherOwner: ["owners"], // owns unit 7
    revoked: [],
    otherBoard: [],
    outsider: [],
  };

  for (const table of ["documents", "document_pages", "chunks"] as const) {
    it.each(Object.entries(expected))(`${table}: %s sees exactly its documents`, async (persona, kinds) => {
      expect(await visible(persona as Persona, table)).toEqual([...kinds].sort());
    });
  }

  it("hides a soft-deleted document from owners but not from the board", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into documents (id, building_id, title, visibility, published, status, file_key,
         file_sha256, mime_type, size_bytes, deleted_at)
       values ($1, $2, 'gone', 'owners', true, 'review', $3, $4, 'application/pdf', 1, now())`,
      [id, w.buildingA, `b/${w.buildingA}/d/${id}/v1.pdf`, randomHex()],
    );
    const seen = (persona: Persona) =>
      asUser(w.users[persona], (c) => c.query("select 1 from documents where id = $1", [id]));
    expect((await seen("owner")).rowCount).toBe(0);
    expect((await seen("board")).rowCount).toBe(1);
  });
});

describe("children follow their document (TB2 T)", () => {
  it("overwrites a laxer visibility on insert", async () => {
    const [page] = await ownerQuery<{ visibility: string; published: boolean }>(
      `insert into document_pages (document_id, building_id, visibility, published, page_no, text,
         text_source, char_count)
       values ($1, $2, 'owners', true, 5, 'x', 'pdf_text', 1) returning visibility, published`,
      [w.documents.board, w.buildingA],
    );
    expect(page).toEqual({ visibility: "board", published: false });
  });

  it("propagates a change of audience and publication in the same transaction", async () => {
    await asUser(w.users.board, (c) =>
      c.query(`update documents set visibility = 'unit', unit_id = $2 where id = $1`, [
        w.documents.unpublished,
        w.units.a7,
      ]),
    );
    await asUser(w.users.board, (c) =>
      c.query(`update documents set published = true where id = $1`, [w.documents.unpublished]),
    );
    const children = await ownerQuery<{ visibility: string; unit_id: string; published: boolean }>(
      `select visibility, unit_id, published from document_pages where document_id = $1
       union all
       select visibility, unit_id, published from chunks where document_id = $1`,
      [w.documents.unpublished],
    );
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      expect(child).toEqual({ visibility: "unit", unit_id: w.units.a7, published: true });
    }
    // Now unit 7's owner sees it, unit 12's owner does not.
    expect(await visible("otherOwner", "chunks")).toContain("unpublished");
    expect(await visible("owner", "chunks")).not.toContain("unpublished");
  });

  it("refuses to publish a document that is not processed", async () => {
    const id = randomUUID();
    await ownerQuery(
      `insert into documents (id, building_id, title, visibility, status, file_key, file_sha256,
         mime_type, size_bytes)
       values ($1, $2, 'raw', 'owners', 'processing', $3, $4, 'application/pdf', 1)`,
      [id, w.buildingA, `b/${w.buildingA}/d/${id}/v1.pdf`, "a".repeat(64)],
    );
    await expect(
      asUser(w.users.board, (c) => c.query("update documents set published = true where id = $1", [id])),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects a second live copy of the same file in a building (AC8)", async () => {
    const sha = "b".repeat(64);
    const insert = () => {
      const id = randomUUID();
      return asUser(w.users.board, (c) =>
        c.query(
          `insert into documents (id, building_id, title, visibility, file_key, file_sha256,
             mime_type, size_bytes, uploaded_by_id)
           values ($1, $2, 'dup', 'board', $3, $4, 'application/pdf', 1, $5)`,
          [id, w.buildingA, `b/${w.buildingA}/d/${id}/v1.pdf`, sha, w.users.board],
        ),
      );
    };
    await insert();
    await expect(insert()).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses an object key with anything but ids", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into documents (building_id, title, visibility, file_key, file_sha256, mime_type,
             size_bytes, uploaded_by_id)
           values ($1, 'x', 'board', 'b/x/Jana Nováková.pdf', $2, 'application/pdf', 1, $3)`,
          [w.buildingA, "c".repeat(64), w.users.board],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("AI budget (ADR 0008)", () => {
  const reserve = (persona: Persona, key: string, estimate: number) =>
    asUser(w.users[persona], (c) =>
      c.query<{ id: string }>(
        `select app.reserve_ai_budget($1, 'classify', 'claude-haiku-5-5', 'classify.v1', $2, $3,
           null, $4, 10000000000)::text as id`,
        [w.buildingA, estimate, key, 2_000_000],
      ),
    ).then((r) => r.rows[0]?.id);

  it("reserves once per idempotency key and settles the real cost", async () => {
    const key = `test:${randomUUID()}`;
    const first = await reserve("board", key, 5_000);
    expect(await reserve("board", key, 5_000)).toBe(first);
    await asUser(w.users.board, (c) =>
      c.query(`select app.settle_ai_call($1, 1234, 100, 10, 0, 0, 50, 'end_turn', null, false)`, [first]),
    );
    const [call] = await ownerQuery<{ status: string; cost_micro_usd: string }>(
      "select status, cost_micro_usd from ai_calls where id = $1",
      [first],
    );
    expect(call).toEqual({ status: "settled", cost_micro_usd: "1234" });
  });

  it("refuses a key that was settled, released, or used by another user, building or purpose (C1)", async () => {
    const settled = `test:${randomUUID()}`;
    const id = await reserve("board", settled, 1_000);
    await asUser(w.users.board, (c) =>
      c.query(`select app.settle_ai_call($1, 10, 1, 1, 0, 0, 5, 'end_turn', null, false)`, [id]),
    );
    await expect(reserve("board", settled, 1_000)).rejects.toMatchObject({ hint: "conflict" });

    const reserved = `test:${randomUUID()}`;
    await reserve("board", reserved, 1_000);
    // Same key, another member of the same building.
    await expect(reserve("owner", reserved, 1_000)).rejects.toMatchObject({ hint: "conflict" });
    // Same key and user, another purpose.
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `select app.reserve_ai_budget($1, 'extract', 'm', 'extract.v1', 1000, $2,
             null, 2000000, 10000000000)`,
          [w.buildingA, reserved],
        ),
      ),
    ).rejects.toMatchObject({ hint: "conflict" });
  });

  it("never reuses a reservation on the interactive path, not even the caller's own (C1)", async () => {
    const key = `test:${randomUUID()}`;
    const tryReserve = () =>
      asUser(w.users.board, (c) =>
        c.query<{ id: string | null }>(
          `select app.try_reserve_ai_budget($1, 'draft_reply', 'm', 'draft.v1', 1000, $2,
             100000000, 2000000, 10000000000)::text as id`,
          [w.buildingA, key],
        ),
      );
    expect((await tryReserve()).rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    await expect(tryReserve()).rejects.toMatchObject({ code: "P0001", hint: "conflict" });
  });

  it("charges a demo copy to the demo pool and a tenth of a building's month (M1)", async () => {
    // Building B is a demo copy (world); its month allows 2 USD / 10.
    const demoReserve = (estimate: number) =>
      asUser(w.users.otherBoard, (c) =>
        c.query<{ id: string }>(
          `select app.reserve_ai_budget($1, 'classify', 'm', 'classify.v1', $2, $3,
             null, 2000000, 10000000000)::text as id`,
          [w.buildingB, estimate, `test:${randomUUID()}`],
        ),
      );
    await expect(demoReserve(300_000)).rejects.toMatchObject({ hint: "over_budget" });
    await demoReserve(100_000);
    const [month] = await ownerQuery<{ limit_micro_usd: string }>(
      `select limit_micro_usd::text from budget_counters
        where scope = 'building_month' and building_id = $1`,
      [w.buildingB],
    );
    expect(month?.limit_micro_usd).toBe("200000");
    // The shared demo pool carries this reservation too (its limit was fixed
    // by the month's first demo reservation in this database).
    const [pool] = await ownerQuery<{ reserved: string }>(
      `select reserved_micro_usd::text as reserved from budget_counters
        where scope = 'demo_month'
          and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`,
    );
    expect(Number(pool?.reserved)).toBeGreaterThanOrEqual(100_000);
  });

  it("refuses a reservation over the building's month without reserving anything", async () => {
    const before = await ownerQuery<{ reserved: string }>(
      `select coalesce(sum(reserved_micro_usd), 0)::text as reserved from budget_counters
        where scope = 'global_month'`,
    );
    // The world's building month allows 2 USD; ask for 3.
    await expect(reserve("board", `test:${randomUUID()}`, 3_000_000)).rejects.toMatchObject({
      code: "P0001",
      hint: "over_budget",
    });
    const after = await ownerQuery<{ reserved: string }>(
      `select coalesce(sum(reserved_micro_usd), 0)::text as reserved from budget_counters
        where scope = 'global_month'`,
    );
    expect(after).toEqual(before);
  });

  it("refuses a reservation for a building the caller is not a member of", async () => {
    await expect(reserve("outsider", `test:${randomUUID()}`, 1_000)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("charges stale reservations their estimate, in the release job's context only (N1)", async () => {
    await expect(
      asUser(w.users.board, (c) => c.query("select app.release_stale_ai_reservations('0 seconds')")),
    ).rejects.toMatchObject({ code: "42501" });
    const id = await reserve("board", `test:${randomUUID()}`, 2_000);
    // Only its own job may run it (security review L9).
    await expect(
      asActor({ k: "job", job: "reclaim_ingest" }, (c) =>
        c.query("select app.release_stale_ai_reservations('0 seconds')"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    const released = await asActor({ k: "job", job: "release_reservations" }, (c) =>
      c.query<{ n: number }>("select app.release_stale_ai_reservations('0 seconds') as n"),
    );
    expect(released.rows[0]?.n).toBeGreaterThanOrEqual(1);
    // Nobody settled it, so the model may have run: never free (re-check N1).
    const [call] = await ownerQuery<{ status: string; cost: string; stop: string }>(
      "select status, cost_micro_usd::text as cost, stop_reason as stop from ai_calls where id = $1",
      [id],
    );
    expect(call).toEqual({ status: "settled", cost: "2000", stop: "stale" });
  });

  it("settles in job context only as the release job (N11)", async () => {
    const id = await reserve("board", `test:${randomUUID()}`, 1_000);
    await asActor({ k: "job", job: "invite-preview" }, (c) =>
      c.query(`select app.settle_ai_call($1, 999999, 0, 0, 0, 0, null, 'x', null, false)`, [id]),
    );
    const [call] = await ownerQuery<{ status: string }>("select status from ai_calls where id = $1", [
      id,
    ]);
    expect(call?.status).toBe("reserved");
    await asUser(w.users.board, (c) =>
      c.query(`select app.settle_ai_call($1, 0, 0, 0, 0, 0, null, 'x', null, true)`, [id]),
    );
  });

  it("an unvouched building also spends from the shared open pool; a trusted one does not (N2)", async () => {
    const pool = async () =>
      (
        await ownerQuery<{ reserved: string; limit: string }>(
          `select reserved_micro_usd::text as reserved, limit_micro_usd::text as limit
             from budget_counters
            where scope = 'open_month'
              and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`,
        )
      )[0];
    const id = await reserve("board", `test:${randomUUID()}`, 3_000);
    const [call] = await ownerQuery<{ pool: string | null }>(
      "select pool::text from ai_calls where id = $1",
      [id],
    );
    expect(call?.pool).toBe("open_month");
    const before = Number((await pool())?.reserved);
    expect(before).toBeGreaterThanOrEqual(3_000);
    // More than the open pool (a quarter of the global month) is refused even
    // though the building's own month would allow it.
    const limit = Number((await pool())?.limit);
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `select app.reserve_ai_budget($1, 'classify', 'm', 'classify.v1', $2, $3,
             null, $4, 10000000000)`,
          [w.buildingA, limit + 1, `test:${randomUUID()}`, limit * 2],
        ),
      ),
    ).rejects.toMatchObject({ hint: "over_budget" });

    await ownerQuery("update buildings set ai_trusted = true where id = $1", [w.buildingA]);
    try {
      const trusted = await reserve("board", `test:${randomUUID()}`, 4_000);
      const [row] = await ownerQuery<{ pool: string | null }>(
        "select pool::text from ai_calls where id = $1",
        [trusted],
      );
      expect(row?.pool).toBeNull();
      expect(Number((await pool())?.reserved)).toBe(before);
    } finally {
      await ownerQuery("update buildings set ai_trusted = false where id = $1", [w.buildingA]);
    }
    // app_user cannot vouch for a building.
    await expect(
      asUser(w.users.board, (c) =>
        c.query("update buildings set ai_trusted = true where id = $1", [w.buildingA]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("frees the pool when the reservation's building is gone (N8)", async () => {
    const id = await asUser(w.users.otherBoard, (c) =>
      c.query<{ id: string }>(
        `select app.reserve_ai_budget($1, 'classify', 'm', 'classify.v1', 7000, $2,
           null, 2000000, 10000000000)::text as id`,
        [w.buildingB, `test:${randomUUID()}`],
      ),
    ).then((r) => r.rows[0]?.id as string);
    const demoReserved = async () =>
      Number(
        (
          await ownerQuery<{ reserved: string }>(
            `select reserved_micro_usd::text as reserved from budget_counters
              where scope = 'demo_month'
                and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`,
          )
        )[0]?.reserved,
      );
    const before = await demoReserved();
    // A recycled copy is deleted mid-call: the row loses its building.
    await ownerQuery("update ai_calls set building_id = null where id = $1", [id]);
    await asActor({ k: "job", job: "release_reservations" }, (c) =>
      c.query("select app.release_stale_ai_reservations('0 seconds')"),
    );
    expect(await demoReserved()).toBeLessThanOrEqual(before - 7_000);
  });
});

describe("stuck ingestion steps (M2.3)", () => {
  it("are listed in job context only, with the uploader to run them as", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query("select * from app.stale_ingest_steps('0 seconds', '0 seconds', 5, 10)"),
      ),
    ).rejects.toMatchObject({ code: "42501" });

    await ownerQuery(
      `insert into ingest_steps (document_id, building_id, content_version, step, status, run_id, updated_at)
       values ($1, $2, 1, 'classify', 'pending', gen_random_uuid(), now() - interval '1 hour')`,
      [w.documents.board, w.buildingA],
    );
    await expect(
      asActor({ k: "job", job: "poll_batches" }, (c) =>
        c.query("select * from app.stale_ingest_steps('0 seconds', '0 seconds', 5, 10)"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    const stale = await asActor({ k: "job", job: "reclaim_ingest" }, (c) =>
      c.query<{ document_id: string; step: string; actor_user_id: string }>(
        "select document_id, step::text, actor_user_id from app.stale_ingest_steps('10 minutes', '15 minutes', 5, 100)",
      ),
    );
    expect(stale.rows).toContainEqual({
      document_id: w.documents.board,
      step: "classify",
      actor_user_id: w.users.board,
    });
  });
});

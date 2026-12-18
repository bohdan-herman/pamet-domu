// The extraction and registers migration (M4.1, M4.7) proven as app_user
// with signed contexts: who sees which register rows (architecture § 6.1,
// threat TB1 I), visibility copied and propagated from the document (TB2
// T), the review columns the board may set, and the batch job function.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, asUser, ownerQuery } from "../support/db";
import { createWorld, randomHex, type Persona, type World } from "../support/world";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});

const PERSONAS_SEEING_OWNERS_DOC: Record<Persona, boolean> = {
  board: true,
  owner: true,
  otherOwner: true,
  revoked: false,
  otherBoard: false,
  outsider: false,
};

async function sees(persona: Persona, table: string, id: string): Promise<boolean> {
  const { rowCount } = await asUser(w.users[persona], (c) =>
    c.query(`select 1 from ${table} where id = $1`, [id]),
  );
  return rowCount === 1;
}

describe("register visibility", () => {
  it.each(Object.entries(PERSONAS_SEEING_OWNERS_DOC))(
    "a confirmed resolution, inspection and owners' deadline of a published document: %s",
    async (persona, expected) => {
      const p = persona as Persona;
      expect(await sees(p, "resolutions", w.registers.resolution)).toBe(expected);
      expect(await sees(p, "inspections", w.registers.inspection)).toBe(expected);
      expect(await sees(p, "obligations", w.registers.obligation)).toBe(expected);
    },
  );

  it("contracts, extracted fields and batch items are the board's only", async () => {
    for (const persona of ["owner", "otherOwner", "revoked", "otherBoard", "outsider"] as const) {
      expect(await sees(persona, "contracts", w.registers.contract)).toBe(false);
      expect(await sees(persona, "extracted_fields", w.registers.field)).toBe(false);
      expect(await sees(persona, "batch_items", w.registers.batchItem)).toBe(false);
    }
    expect(await sees("board", "contracts", w.registers.contract)).toBe(true);
    expect(await sees("board", "extracted_fields", w.registers.field)).toBe(true);
  });

  it("hides pending rows from owners until the board confirms them", async () => {
    const [row] = await ownerQuery<{ id: string }>(
      `insert into resolutions (building_id, document_id, visibility, published, entity_key,
         number, title, text)
       values ($1, $2, 'board', false, 'resolution:77', '77', 'x', 'x') returning id`,
      [w.buildingA, w.documents.owners],
    );
    const id = row?.id ?? "";
    expect(await sees("owner", "resolutions", id)).toBe(false);
    expect(await sees("board", "resolutions", id)).toBe(true);
    await ownerQuery(`update resolutions set review_status = 'confirmed' where id = $1`, [id]);
    expect(await sees("owner", "resolutions", id)).toBe(true);
  });

  it("follows the document's audience: unit letters stay with their unit", async () => {
    const [row] = await ownerQuery<{ id: string; visibility: string }>(
      `insert into inspections (building_id, document_id, visibility, published, entity_key,
         equipment, performed_on, review_status)
       values ($1, $2, 'owners', true, 'inspection', 'lift', '2025-01-01', 'confirmed')
       returning id, visibility`,
      [w.buildingA, w.documents.unit12],
    );
    expect(row?.visibility).toBe("unit"); // copied, not what the insert said
    const id = row?.id ?? "";
    expect(await sees("owner", "inspections", id)).toBe(true); // owns unit 12
    expect(await sees("otherOwner", "inspections", id)).toBe(false);
  });

  it("owner-visible deadlines of a board-only document never reach owners", async () => {
    const [row] = await ownerQuery<{ id: string }>(
      `insert into obligations (building_id, document_id, entity_key, source, title, due_on,
         visibility, review_status)
       values ($1, $2, 'contract:end', 'contract_end', 'x', '2027-01-01', 'owners', 'confirmed')
       returning id`,
      [w.buildingA, w.documents.board],
    );
    expect(await sees("owner", "obligations", row?.id ?? "")).toBe(false);
  });

  it("drops a soft-deleted document's deadlines from owners", async () => {
    const doc = randomUUID();
    await ownerQuery(
      `insert into documents (id, building_id, title, visibility, published, status, file_key,
         file_sha256, mime_type, size_bytes)
       values ($1, $2, 'x', 'owners', true, 'ready', $3, $4, 'application/pdf', 1)`,
      [doc, w.buildingA, `b/${w.buildingA}/d/${doc}/v1.pdf`, randomHex()],
    );
    const [row] = await ownerQuery<{ id: string }>(
      `insert into obligations (building_id, document_id, entity_key, source, title, due_on,
         visibility, review_status)
       values ($1, $2, 'inspection:due', 'inspection_due', 'gas', '2027-01-01', 'owners', 'confirmed')
       returning id`,
      [w.buildingA, doc],
    );
    const id = row?.id ?? "";
    expect(await sees("owner", "obligations", id)).toBe(true);
    await ownerQuery(`update documents set deleted_at = now() where id = $1`, [doc]);
    expect(await sees("owner", "obligations", id)).toBe(false);
  });
});

describe("visibility propagation (TB2 T)", () => {
  it("moves resolutions and inspections with their document in one transaction", async () => {
    await asUser(w.users.board, (c) =>
      c.query(`update documents set visibility = 'board' where id = $1`, [w.documents.owners]),
    );
    try {
      expect(await sees("owner", "resolutions", w.registers.resolution)).toBe(false);
      expect(await sees("owner", "inspections", w.registers.inspection)).toBe(false);
    } finally {
      await asUser(w.users.board, (c) =>
        c.query(`update documents set visibility = 'owners' where id = $1`, [w.documents.owners]),
      );
    }
    expect(await sees("owner", "resolutions", w.registers.resolution)).toBe(true);
  });
});

describe("review columns", () => {
  it("refuses a field inserted as already reviewed", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(
          `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
             field_key, value_json, verification, verify_detail, review_status, reviewed_by_id)
           values ($1, $2, 'contract', 'contract', 0, 'contract.subject', '"x"', 'unverified',
                   'judgement', 'confirmed', $3)`,
          [w.documents.board, w.buildingA, w.users.board],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("lets a board member sign a review only as themselves", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(`update extracted_fields set reviewed_by_id = $2 where id = $1`, [
          w.registers.field,
          w.users.owner,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    const { rowCount } = await asUser(w.users.board, (c) =>
      c.query(
        `update extracted_fields set review_status = 'pending', reviewed_by_id = $2 where id = $1`,
        [w.registers.field, w.users.board],
      ),
    );
    expect(rowCount).toBe(1);
  });

  it("never moves a field to another document or building (no column grant)", async () => {
    await expect(
      asUser(w.users.board, (c) =>
        c.query(`update extracted_fields set document_id = $2 where id = $1`, [
          w.registers.field,
          w.documents.board,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("lets the board flag chunks superseded but never rewrite their text", async () => {
    const { rowCount } = await asUser(w.users.board, (c) =>
      c.query(`update chunks set superseded = superseded where id = $1`, [w.chunks.owners]),
    );
    expect(rowCount).toBe(1);
    await expect(
      asUser(w.users.board, (c) =>
        c.query(`update chunks set text = 'x' where id = $1`, [w.chunks.owners]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("keeps manual deadlines without a document and derived ones with one", async () => {
    await expect(
      ownerQuery(
        `insert into obligations (building_id, source, title, due_on)
         values ($1, 'inspection_due', 'x', '2027-01-01')`,
        [w.buildingA],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("supersession and postponed deadlines (M8 QA fix pass)", () => {
  async function resolution(number: string): Promise<string> {
    const [row] = await ownerQuery<{ id: string }>(
      `insert into resolutions (building_id, document_id, visibility, published, entity_key,
         number, title, text, topic)
       values ($1, $2, 'board', false, $3, $4, 'x', 'x', 'other') returning id`,
      [w.buildingA, w.documents.owners, `resolution:${number}:${randomUUID()}`, number],
    );
    return row?.id ?? "";
  }

  it("refuses a supersession cycle even from the board (QA-08)", async () => {
    const a = await resolution("81");
    const b = await resolution("82");
    const c = await resolution("83");
    const link = (old: string, by: string) =>
      asUser(w.users.board, (q) =>
        q.query(`update resolutions set superseded_by_id = $2 where id = $1`, [old, by]),
      );
    await link(a, b);
    await link(b, c);
    await expect(link(c, a)).rejects.toMatchObject({ code: "23514" });
    await expect(link(b, a)).rejects.toMatchObject({ code: "23514" });
    await expect(link(a, a)).rejects.toMatchObject({ code: "23514" });
  });

  it("lets the board, never an owner, mark a deadline's date as its own (QA-07)", async () => {
    const set = (persona: Persona) =>
      asUser(w.users[persona], (c) =>
        c.query(`update obligations set due_on_set_by_board = true where id = $1`, [
          w.registers.obligation,
        ]),
      );
    expect((await set("owner")).rowCount).toBe(0);
    expect((await set("board")).rowCount).toBe(1);
  });
});

describe("app.batch_items_due (M4.8)", () => {
  it("answers only in a job context", async () => {
    await expect(
      asUser(w.users.board, (c) => c.query("select * from app.batch_items_due(10)")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asActor({ k: "job", job: "retention" }, (c) => c.query("select * from app.batch_items_due(10)")),
    ).rejects.toMatchObject({ code: "42501" });
    const rows = await asActor({ k: "job", job: "poll_batches" }, (c) =>
      c.query<{ id: string; actor_user_id: string }>("select * from app.batch_items_due(1000)"),
    );
    expect(rows.rows).toContainEqual(
      expect.objectContaining({ id: w.registers.batchItem, actor_user_id: w.users.board }),
    );
  });
});

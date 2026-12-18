// M7 below the UI, against real Postgres: the world's building A becomes
// the demo template, app.clone_demo_building copies it for fresh persona
// users, and the copy is checked table by table: every building-scoped
// table is either copied (same rows as the template) or skipped on purpose;
// each persona sees in the copy exactly what their template counterpart
// sees in the template; nobody reaches across copies; the cap recycles the
// oldest copy and the purge deletes it with its users and files (AC13, AC14).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DemoPersonaUsers } from "@/lib/demo";
import {
  cloneDemoBuilding,
  deleteDemoCopy,
  listExpiredDemoCopies,
  loadDemoTemplate,
  pendingTemplateSteps,
  type DemoTemplate,
} from "@/server/dal/demo";
import { mapTemplateMembers } from "@/server/demo/personas";
import { purgeDemoCopies } from "@/server/demo/purge";
import { createLogger } from "@/server/platform/logger";
import { asActor, asUser, ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
let template: DemoTemplate;

/** Building-scoped tables the clone copies, with the template rows it takes. */
const COPIED: Record<string, string> = {
  units: "true",
  memberships: "status = 'active'",
  unit_owners: "membership_id in (select id from memberships where status = 'active')",
  documents: "deleted_at is null",
  document_pages: "true",
  chunks: "true",
  ingest_steps: "status in ('done', 'failed', 'skipped')",
  extracted_fields: "true",
  resolutions: "true",
  contracts: "true",
  inspections: "true",
  obligations: "true",
  announcements: "true",
  requests: "true",
  request_messages: "true",
  request_reads: "true",
};

/** Building-scoped tables the clone leaves out, and why (migration header). */
const SKIPPED = [
  "invites", // codes are secrets
  "audit_log", // the copy starts its own trail (one demo.create row)
  "ai_calls", // each copy has its own spend
  "budget_counters",
  "batch_items", // in-flight API work
  "conversations", // private to their author
  "messages",
  "mcp_connections", // personal grants
  "demo_copies", // the copy's own row is written by the clone itself
];

async function newUser(name: string): Promise<string> {
  const id = randomUUID();
  await ownerQuery(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
    id,
    name,
    `${id}@demo.invalid`,
  ]);
  return id;
}

/** Persona users for one copy, and the clone's member map. */
async function personasFor(t: DemoTemplate) {
  const slots = mapTemplateMembers(t.members);
  if (!slots) throw new Error("world building A does not fit the personas");
  const personas: DemoPersonaUsers = [];
  const map: { from: string; to: string }[] = [];
  for (const slot of slots) {
    const userId = await newUser(slot.key);
    personas.push({ key: slot.key, userId });
    map.push({ from: slot.templateUserId, to: userId });
  }
  const userOf = (key: string) => {
    const persona = personas.find((p) => p.key === key);
    if (!persona) throw new Error(`no persona ${key}`);
    return persona.userId;
  };
  return { personas, map, userOf };
}

const cloneResult = (p: Awaited<ReturnType<typeof personasFor>>, maxActiveCopies = 100) =>
  cloneDemoBuilding({
    templateId: template.templateId,
    map: p.map,
    personas: p.personas,
    ttlHours: 24,
    maxActiveCopies,
  });

async function clone(p: Awaited<ReturnType<typeof personasFor>>, maxActiveCopies = 100) {
  const result = await cloneResult(p, maxActiveCopies);
  if (!result.ok) throw new Error(result.code);
  return result;
}

/** Ages every live copy past the 30-minute recycling floor (security review M2). */
const ageLiveCopies = () =>
  ownerQuery(
    "update demo_copies set created_at = created_at - interval '1 hour' where expires_at > now()",
  );

const visibleTitles = (userId: string, buildingId: string) =>
  asUser(userId, (c) =>
    c
      .query<{ title: string }>(
        "select title from documents where building_id = $1 order by title",
        [buildingId],
      )
      .then((r) => r.rows.map((row) => row.title)),
  );

beforeAll(async () => {
  w = await createWorld();
  await ownerQuery("update buildings set is_demo_template = false where is_demo_template");
  await ownerQuery("update buildings set is_demo_template = true where id = $1", [w.buildingA]);
  const loaded = await loadDemoTemplate();
  if (!loaded) throw new Error("template not found");
  template = loaded;
});

afterAll(async () => {
  await ownerQuery("update buildings set is_demo_template = false where id = $1", [w.buildingA]);
});

describe("named job contexts (security review L9)", () => {
  it("refuses a demo function to another job's context", async () => {
    await expect(
      asActor({ k: "job", job: "retention" }, (c) => c.query("select * from app.demo_template()")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asActor({ k: "job", job: "demo.clone" }, (c) =>
        c.query("select * from app.purge_retention('365 days')"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the demo template", () => {
  it("is found with its active members and their unit labels", () => {
    expect(template.templateId).toBe(w.buildingA);
    expect(template.members).toHaveLength(3);
    expect(template.members).toContainEqual({
      userId: w.users.owner,
      role: "owner",
      unitLabels: ["12"],
    });
  });

  it("is refused to a user context", async () => {
    await expect(
      asUser(w.users.board, (c) => c.query("select * from app.demo_template()")),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("a private copy", () => {
  let copy: string;
  let p: Awaited<ReturnType<typeof personasFor>>;

  beforeAll(async () => {
    p = await personasFor(template);
    copy = (await clone(p)).buildingId;
  });

  it("classifies every building-scoped table as copied or skipped", async () => {
    const rows = await ownerQuery<{ table_name: string }>(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'building_id'`,
    );
    const tables = rows.map((r) => r.table_name).sort();
    expect(tables).toEqual([...Object.keys(COPIED), ...SKIPPED].sort());
  });

  it("copies every copied table row for row", async () => {
    for (const [table, filter] of Object.entries(COPIED)) {
      const [counts] = await ownerQuery<{ template: number; copy: number }>(
        `select (select count(*) from ${table} where building_id = $1 and ${filter})::int as template,
                (select count(*) from ${table} where building_id = $2)::int as copy`,
        [w.buildingA, copy],
      );
      expect(counts?.copy, table).toBe(counts?.template);
      expect(counts?.template).toBeGreaterThan(0);
    }
  });

  it("gives every copied row an RFC 9562 id, as the app's zod schemas require", async () => {
    // A derived id that is not version 4 / variant 10 fails z.uuid(): stored
    // citations would drop out of a reloaded answer and document URLs 404.
    for (const table of Object.keys(COPIED)) {
      const [row] = await ownerQuery<{ id: string | null }>(
        `select min(id::text) as id from ${table}
          where building_id = $1
            and id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
        [copy],
      );
      expect(row?.id, table).toBeNull();
    }
  });

  it("skips the skipped tables, except its own trail and row", async () => {
    for (const table of SKIPPED) {
      const [row] = await ownerQuery<{ n: number }>(
        `select count(*)::int as n from ${table} where building_id = $1`,
        [copy],
      );
      const expected = table === "audit_log" || table === "demo_copies" ? 1 : 0;
      expect({ table, n: row?.n }).toEqual({ table, n: expected });
    }
  });

  it("shares the template's files instead of copying them", async () => {
    const [row] = await ownerQuery<{ foreign: number }>(
      `select count(*)::int as foreign from documents
        where building_id = $1 and file_key not in
              (select file_key from documents where building_id = $2)`,
      [copy, w.buildingA],
    );
    expect(row?.foreign).toBe(0);
  });

  it("keeps every document's audience: each persona sees what their counterpart sees", async () => {
    const pairs = [
      [w.users.board, p.userOf("marek")],
      [w.users.owner, p.userOf("jana")],
      [w.users.otherOwner, p.userOf("petr")],
    ] as const;
    for (const [templateUser, persona] of pairs) {
      expect(await visibleTitles(persona, copy)).toEqual(
        await visibleTitles(templateUser, w.buildingA),
      );
    }
    // Jana's unit letter is not Petr's.
    expect((await visibleTitles(p.userOf("jana"), copy)).length).toBeGreaterThan(
      (await visibleTitles(p.userOf("petr"), copy)).length,
    );
  });

  it("lists its personas and expiry to its members only", async () => {
    const read = (userId: string) =>
      asUser(userId, (c) =>
        c
          .query("select personas from demo_copies where building_id = $1", [copy])
          .then((r) => r.rowCount),
      );
    expect(await read(p.userOf("jana"))).toBe(1);
    expect(await read(w.users.owner)).toBe(0);
  });

  it("is not reachable from the template, another copy or the outside", async () => {
    const other = await personasFor(template);
    const otherCopy = (await clone(other)).buildingId;
    expect(await visibleTitles(p.userOf("marek"), otherCopy)).toEqual([]);
    expect(await visibleTitles(other.userOf("marek"), copy)).toEqual([]);
    expect(await visibleTitles(w.users.board, copy)).toEqual([]);
    expect(await visibleTitles(w.users.outsider, copy)).toEqual([]);
  });

  it("refuses a member map that does not match the template", async () => {
    const q = await personasFor(template);
    await expect(
      cloneDemoBuilding({
        templateId: template.templateId,
        map: q.map.slice(1),
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
      }),
    ).rejects.toThrow(/persona map/);
    // Users already in a building cannot become personas.
    await expect(
      cloneDemoBuilding({
        templateId: template.templateId,
        map: q.map.map((pair, i) => (i === 0 ? { ...pair, to: p.userOf("marek") } : pair)),
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
      }),
    ).rejects.toThrow(/persona map/);
  });

  it("refuses to clone a building that is not the template", async () => {
    const q = await personasFor(template);
    await expect(
      cloneDemoBuilding({
        templateId: copy,
        map: q.map,
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
      }),
    ).rejects.toThrow(/not the demo template/);
  });

  it("keeps every cited date as its page states it; past deadlines are done on their day (N-1)", async () => {
    const docs = await ownerQuery<{ id: string }>(
      `select id::text from documents where building_id = $1 and deleted_at is null
        order by created_at, id limit 2`,
      [w.buildingA],
    );
    const [older, newer] = docs.map((d) => d.id);
    if (!older || !newer) throw new Error("building A needs two documents");
    const tag = randomUUID().slice(0, 8);
    const day = (offset: number) =>
      ownerQuery<{ d: string }>(
        "select ((now() at time zone 'Europe/Prague')::date + $1::int)::text as d",
        [offset],
      ).then((rows) => rows[0]?.d as string);
    const obligation = (key: string, due: string, review: string, source = "defect_fix") =>
      ownerQuery(
        `insert into obligations (building_id, document_id, entity_key, source, title, due_on,
           status, visibility, review_status, page_no)
         values ($1, $2, $3, $4::obligation_source, $3, $5::date, 'open', 'board',
                 $6::review_status, 1)`,
        [w.buildingA, older, `${key}:${tag}`, source, due, review],
      );
    await obligation("past", await day(-40), "confirmed");
    await obligation("future", await day(40), "confirmed");
    await obligation("unreviewed", await day(-40), "pending");
    // A lapsed "next inspection" of the lift that a newer report waiting in
    // review settles: it stays open (the demo's review step).
    for (const [documentId, performed, review] of [
      [older, await day(-400), "confirmed"],
      [newer, await day(-10), "pending"],
    ] as const) {
      await ownerQuery(
        `insert into inspections (building_id, document_id, visibility, published, entity_key,
           equipment, performed_on, next_due_on, review_status)
         values ($1, $2, 'owners', true, $3, 'lift', $4::date, $4::date + 365, $5::review_status)`,
        [w.buildingA, documentId, `inspection:${tag}`, performed, review],
      );
    }
    await obligation("inspection", await day(-35), "confirmed", "inspection_due");

    const result = await cloneResult(await personasFor(template));
    if (!result.ok) throw new Error(result.code);
    const rows = await ownerQuery<{
      key: string;
      template_due: string;
      copy_due: string;
      status: string;
      completed: string | null;
    }>(
      `select split_part(t.entity_key, ':', 1) as key, t.due_on::text as template_due,
              c.due_on::text as copy_due, c.status::text as status,
              (c.completed_at at time zone 'Europe/Prague')::date::text as completed
         from obligations t
         join obligations c on c.building_id = $2 and c.entity_key = t.entity_key
        where t.building_id = $1 and t.entity_key like '%:' || $3`,
      [w.buildingA, result.buildingId, tag],
    );
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    for (const row of rows) expect(row.copy_due).toBe(row.template_due);
    expect(byKey.past).toMatchObject({ status: "done", completed: byKey.past?.template_due });
    expect(byKey.future).toMatchObject({ status: "open", completed: null });
    expect(byKey.unreviewed).toMatchObject({ status: "open", completed: null });
    expect(byKey.inspection).toMatchObject({ status: "open", completed: null });

    // Every other cited date is copied as written.
    const [same] = await ownerQuery<{ inspections: boolean; contracts: boolean }>(
      `select (select array_agg((performed_on, next_due_on) order by entity_key, performed_on)
                 from inspections where building_id = $1)::text
            = (select array_agg((performed_on, next_due_on) order by entity_key, performed_on)
                 from inspections where building_id = $2)::text as inspections,
              (select array_agg((end_date, next_notice_on) order by entity_key)
                 from contracts where building_id = $1)::text
            is not distinct from (select array_agg((end_date, next_notice_on) order by entity_key)
                 from contracts where building_id = $2)::text as contracts`,
      [w.buildingA, result.buildingId],
    );
    expect(same).toEqual({ inspections: true, contracts: true });
    // Activity, which quotes nothing, lands at the clone's moment.
    const [latest] = await ownerQuery<{ ago: number }>(
      `select extract(epoch from now() - max(last_activity_at))::int as ago
         from requests where building_id = $1`,
      [result.buildingId],
    );
    expect(latest?.ago).toBeGreaterThanOrEqual(0);
    expect(latest?.ago).toBeLessThan(5);
  });
});

describe("the template's ingestion", () => {
  it("lists the template's pending steps under the reclaim job (security re-check N4)", async () => {
    // One finished step of the template's current version, put back to pending.
    const [step] = await ownerQuery<{
      id: string;
      document_id: string;
      step: string;
      status: string;
    }>(
      `select s.id::text, s.document_id::text, s.step::text, s.status::text
         from ingest_steps s join documents d on d.id = s.document_id
        where s.building_id = $1 and d.deleted_at is null and d.uploaded_by_id is not null
          and s.content_version = d.content_version
        order by s.created_at limit 1`,
      [w.buildingA],
    );
    if (!step) throw new Error("building A has no ingestion step");
    await ownerQuery("update ingest_steps set status = 'pending', attempts = 0 where id = $1", [
      step.id,
    ]);
    try {
      const steps = await pendingTemplateSteps(template.templateId);
      expect(steps).toContainEqual(
        expect.objectContaining({ documentId: step.document_id, step: step.step }),
      );
      expect(steps.every((s) => s.buildingId === template.templateId)).toBe(true);
    } finally {
      await ownerQuery("update ingest_steps set status = $2::step_status where id = $1", [
        step.id,
        step.status,
      ]);
    }
  });
});

describe("the cap and the purge", () => {
  it("never recycles a copy younger than 30 minutes: the demo is full instead (M2)", async () => {
    // Copies of earlier runs live 24 h and are old enough to recycle: expire
    // them, so every live copy is a young one.
    await ownerQuery(
      `update demo_copies set expires_at = now()
        where expires_at > now() and created_at < now() - interval '30 minutes'`,
    );
    await clone(await personasFor(template));
    const [live] = await ownerQuery<{ n: number }>(
      "select count(*)::int as n from demo_copies where expires_at > now()",
    );
    const q = await personasFor(template);
    const fresh = await ownerQuery<{ n: number }>(
      `select count(*)::int as n from demo_copies
        where expires_at > now() and created_at > now() - interval '30 minutes'`,
    );
    expect(fresh[0]?.n).toBeGreaterThan(0);
    expect(await cloneResult(q, live?.n ?? 1)).toEqual({ ok: false, code: "demo_full" });
    const [after] = await ownerQuery<{ n: number }>(
      "select count(*)::int as n from demo_copies where expires_at > now()",
    );
    expect(after?.n).toBe(live?.n);
  });

  it("recycles the oldest copy and purges it with its users and files", async () => {
    const first = await personasFor(template);
    const old = (await clone(first)).buildingId;
    await ageLiveCopies();
    const second = await personasFor(template);
    const result = await clone(second, 1);
    expect(result.recycled).toBeGreaterThanOrEqual(1);

    const expired = await listExpiredDemoCopies(100);
    const listed = expired.find((c) => c.buildingId === old);
    expect(listed?.userIds.sort()).toEqual(first.personas.map((p) => p.userId).sort());
    expect(expired.some((c) => c.buildingId === result.buildingId)).toBe(false);

    const deletedFiles: string[] = [];
    // The test database lives across runs and recycled copies of earlier
    // runs are expired too; purge them all, not one batch of the oldest.
    const outcome = await purgeDemoCopies(
      {
        listExpired: listExpiredDemoCopies,
        deleteUsers: async (userIds) => {
          await ownerQuery("delete from auth_users where id = any($1::uuid[])", [userIds]);
        },
        deleteFiles: async (buildingId) => {
          deletedFiles.push(buildingId);
          return 0;
        },
        deleteCopy: deleteDemoCopy,
        log: createLogger({ requestId: "test" }),
      },
      10_000,
    );
    expect(outcome.failed).toBe(0);
    expect(deletedFiles).toContain(old);
    expect(deletedFiles).not.toContain(w.buildingA);
    expect(await ownerQuery("select 1 from buildings where id = $1", [old])).toHaveLength(0);
    expect(
      await ownerQuery("select 1 from auth_users where id = any($1::uuid[])", [
        first.personas.map((p) => p.userId),
      ]),
    ).toHaveLength(0);
    // The template and the live copy are untouched.
    expect(await ownerQuery("select 1 from buildings where id = $1", [w.buildingA])).toHaveLength(
      1,
    );
    expect(
      await ownerQuery("select 1 from buildings where id = $1", [result.buildingId]),
    ).toHaveLength(1);
  });

  it("deletes only expired copies, never the template or a live copy", async () => {
    expect(await deleteDemoCopy(w.buildingA)).toBe(false);
    const live = (await clone(await personasFor(template))).buildingId;
    expect(await deleteDemoCopy(live)).toBe(false);
  });

  it("purges nothing from a user context", async () => {
    await expect(
      asActor({ k: "user", uid: w.users.board }, (c) =>
        c.query("select app.delete_demo_copy($1::uuid)", [w.buildingA]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

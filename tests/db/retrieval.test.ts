// Hybrid retrieval (M3.1, ADR 0009) as app_user under RLS: each persona's
// candidates are exactly the chunks it may see (ADR 0004 T5's SQL half),
// the relevance floor drops unrelated passages, and the statement keeps its
// plan at 5,000 chunks (EXPLAIN ANALYZE snapshot, budget p95 ≤ 150 ms).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ftsQuery, hybridSearchSql, searchPassages } from "@/server/dal/retrieval";
import { fakeEmbed } from "@/server/retrieval/embed";
import { asUser, ownerQuery, testDb, withClient } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, DOCUMENT_KINDS, randomHex, type Persona, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await disconnect();
});

const viewer = (persona: Persona) => ({
  userId: w.users[persona],
  buildingId: persona === "otherBoard" ? w.buildingB : w.buildingA,
  membershipId: randomUUID(),
  role: persona === "board" || persona === "otherBoard" ? ("board" as const) : ("owner" as const),
  unitIds: [],
});

const search = (persona: Persona, question: string, minSimilarity = 0.5) =>
  searchPassages(viewer(persona), { question, vector: fakeEmbed(question), minSimilarity });

describe("ftsQuery", () => {
  it("keeps content words, folds diacritics and searches longer words as prefixes", () => {
    expect(ftsQuery("Můžu si dát klimatizaci na balkon?")).toBe("dat | klimatiz:* | balko:*");
  });

  it("is empty when only stopwords or symbols remain, and never contains tsquery syntax", () => {
    expect(ftsQuery("a co je to? !!! & | :*")).toBe("");
    expect(ftsQuery("x' | ! (canary) <-> foo:*")).toBe("canar:* | foo");
  });
});

describe("retrieval sees only what the asker may see (T5, SQL half)", () => {
  const expected: Record<Persona, string[]> = {
    board: ["board", "owners", "unit12", "unpublished"],
    owner: ["owners", "unit12"],
    otherOwner: ["owners"],
    revoked: [],
    otherBoard: [],
    outsider: [],
  };

  for (const persona of Object.keys(expected) as Persona[]) {
    it(`${persona}: ${expected[persona].join(", ") || "nothing"}`, async () => {
      const passages = await search(persona, "canary text");
      const kinds = DOCUMENT_KINDS.filter((kind) =>
        passages.some((p) => p.chunkId === w.chunks[kind]),
      ).sort();
      expect(kinds).toEqual([...expected[persona]].sort());
    });
  }

  it("returns no passage of another building, whatever the question names", async () => {
    const passages = await search("otherBoard", `canary text ${w.buildingA}`);
    expect(passages).toEqual([]);
  });

  it("drops a deleted document's chunks", async () => {
    const id = w.documents.owners;
    await ownerQuery("update documents set deleted_at = now() where id = $1", [id]);
    try {
      const passages = await search("owner", "canary text");
      expect(passages.map((p) => p.documentId)).not.toContain(id);
    } finally {
      await ownerQuery("update documents set deleted_at = null where id = $1", [id]);
    }
  });
});

describe("relevance floor", () => {
  it("returns nothing without a full-text hit or a close vector (→ not found, no model call)", async () => {
    expect(await search("board", "zcela nesouvisející otázka o počasí")).toEqual([]);
  });

  it("keeps a passage whose vector is close enough even without a word in common", async () => {
    await ownerQuery("update chunks set embedding = $1::halfvec(1024) where id = $2", [
      `[${fakeEmbed("klimatizace balkon").join(",")}]`,
      w.chunks.owners,
    ]);
    try {
      const passages = await search("owner", "klimatizace balkon", 0.5);
      // The words match the vector exactly (fake embedder) but not the text.
      expect(passages.map((p) => p.chunkId)).toContain(w.chunks.owners);
      expect(await search("owner", "klimatizace balkon", 1.01)).toEqual([]);
    } finally {
      await ownerQuery("update chunks set embedding = null where id = $1", [w.chunks.owners]);
    }
  });

  it("carries the page texts the citation offsets point into", async () => {
    const [passage] = await search("owner", "canary text");
    expect(passage?.pageTexts).toEqual(["Čl. 1 canary text"]);
  });
});

describe("EXPLAIN ANALYZE at 5,000 chunks (M3.1 snapshot)", () => {
  const building = randomUUID();
  const doc = randomUUID();
  const board = randomUUID();

  beforeAll(async () => {
    await withClient(testDb().ownerUrl, async (c) => {
      await c.query("begin");
      await c.query(`insert into auth_users (id, name, email) values ($1, 'perf', $2)`, [
        board,
        `${board}@test.invalid`,
      ]);
      await c.query(`insert into buildings (id, name, created_by_id) values ($1, 'perf', $2)`, [
        building,
        board,
      ]);
      await c.query(
        `insert into memberships (building_id, user_id, role, status) values ($1, $2, 'board', 'active')`,
        [building, board],
      );
      await c.query(
        `insert into documents (id, building_id, title, visibility, published, status, file_key,
           file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
         values ($1, $2, 'perf', 'owners', true, 'ready', $3, $4, 'application/pdf', 1, 1, $5)`,
        [doc, building, `b/${building}/d/${doc}/v1.pdf`, randomHex(), board],
      );
      await c.query(
        `insert into chunks (document_id, building_id, visibility, published, ordinal, page_from,
           page_to, char_start, char_end, text, token_count, content_hash, embedding)
         select $1, $2, 'board', false, g, 1, 1, 0, 10,
                'chunk ' || g || case when g % 50 = 0 then ' klimatizace balkon' else ' text' end,
                300, md5(g::text) || md5(g::text),
                (select array_agg(random() - 0.5)::real[] from generate_series(1, 1024)
                  where g > 0)::halfvec(1024)
           from generate_series(1, 5000) g`,
        [doc, building],
      );
      await c.query("commit");
      await c.query("analyze public.chunks");
    });
  });

  // Expected plan (ADR 0009: no ANN index below ~50K chunks): the vector
  // branch an exact scan of the building's chunks, the full-text branch a
  // bitmap scan of chunks_tsv_gin. Written in build mode; the first run
  // (M8) records its time in docs/perf.md.
  it("uses the full-text index and stays well inside the latency budget", async () => {
    const statement = hybridSearchSql({
      buildingId: building,
      vector: fakeEmbed("klimatizace na balkoně"),
      tsquery: ftsQuery("klimatizace na balkoně"),
      limit: 8,
    });
    const [plan] = await asUser(board, async (c) => {
      const result = await c.query<{ "QUERY PLAN": unknown }>(
        `explain (analyze, format json) ${statement.text}`,
        statement.values as unknown[],
      );
      return result.rows.map((r) => r["QUERY PLAN"]);
    });
    const text = JSON.stringify(plan);
    expect(text).toContain("chunks_tsv_gin");
    const time = (plan as [{ "Execution Time": number }])[0]["Execution Time"];
    // The budget is 150 ms p95 on Neon (docs/perf.md); a local run has headroom.
    expect(time).toBeLessThan(150);
  });
});

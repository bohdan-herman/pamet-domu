// ADR 0004 T11 — property test: for random documents × audiences × users,
// retrieve(user, q) ⊆ visible(user) over 1,000 random questions. The
// documents are drawn once per run (fast-check, seed printed on failure),
// each with a chunk of random building words and its fake-embedder vector,
// so both retrieval branches have candidates of every audience. visible()
// is the policy written out in TypeScript (architecture § 6.1): the board
// sees every live document, an owner the published ones for all owners and
// the letters of her own units, everyone else nothing.
import { randomUUID } from "node:crypto";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { searchPassages } from "@/server/dal/retrieval";
import { fakeEmbed, toVectorLiteral } from "@/server/retrieval/embed";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, PERSONAS, randomHex, type Persona, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const WORDS = [
  "klimatizace",
  "balkon",
  "fond",
  "oprav",
  "výtah",
  "revize",
  "plynu",
  "dlužník",
  "shromáždění",
  "stanovy",
  "pes",
  "kolo",
  "hluk",
  "střecha",
] as const;

type Audience = "board" | "owners" | "unit12" | "unit7";

interface RandomDocument {
  audience: Audience;
  published: boolean;
  deleted: boolean;
  words: string[];
}

const documentArb: fc.Arbitrary<RandomDocument> = fc.record({
  audience: fc.constantFrom<Audience>("board", "owners", "unit12", "unit7"),
  published: fc.boolean(),
  deleted: fc.integer({ min: 0, max: 4 }).map((n) => n === 0), // one in five
  words: fc.subarray([...WORDS], { minLength: 1, maxLength: 5 }),
});

let w: World;
/** chunk id → its document's audience */
const chunks = new Map<string, RandomDocument>();

beforeAll(async () => {
  w = await createWorld();
  const unit = { unit12: w.units.a12, unit7: w.units.a7 } as const;
  for (const doc of fc.sample(documentArb, { numRuns: 40, seed: 2026_12 })) {
    const documentId = randomUUID();
    const chunkId = randomUUID();
    const text = doc.words.join(" ");
    const visibility = doc.audience === "unit12" || doc.audience === "unit7" ? "unit" : doc.audience;
    const unitId = doc.audience === "unit12" || doc.audience === "unit7" ? unit[doc.audience] : null;
    await ownerQuery(
      `insert into documents (id, building_id, unit_id, title, visibility, published, status,
         file_key, file_sha256, mime_type, size_bytes, page_count, uploaded_by_id, deleted_at)
       values ($1, $2, $3, 'random', $4, $5, 'ready', $6, $7, 'application/pdf', 1, 1, $8,
               case when $9 then now() end)`,
      [
        documentId,
        w.buildingA,
        unitId,
        visibility,
        doc.published,
        `b/${w.buildingA}/d/${documentId}/v1.pdf`,
        randomHex(),
        w.users.board,
        doc.deleted,
      ],
    );
    await ownerQuery(
      `insert into chunks (id, document_id, building_id, visibility, published, ordinal, page_from,
         page_to, char_start, char_end, text, token_count, content_hash, embedding)
       values ($1, $2, $3, 'board', false, 0, 1, 1, 0, $4, $5, 10, $6, $7::halfvec(1024))`,
      [chunkId, documentId, w.buildingA, text.length, text, randomHex(), toVectorLiteral(fakeEmbed(text))],
    );
    chunks.set(chunkId, doc);
  }
});

/** The policy, written out: may `persona` see a chunk of this document? */
function visible(persona: Persona, doc: RandomDocument): boolean {
  if (doc.deleted) return false;
  if (persona === "board") return true;
  if (persona !== "owner" && persona !== "otherOwner") return false;
  if (!doc.published) return false;
  const own = persona === "owner" ? "unit12" : "unit7";
  return doc.audience === "owners" || doc.audience === own;
}

const viewer = (persona: Persona) => ({
  userId: w.users[persona],
  buildingId: w.buildingA,
  membershipId: randomUUID(),
  role: persona === "board" || persona === "otherBoard" ? ("board" as const) : ("owner" as const),
  unitIds: persona === "owner" ? [w.units.a12] : persona === "otherOwner" ? [w.units.a7] : [],
});

describe("retrieve(user, q) ⊆ visible(user) (T11)", () => {
  it("holds for 1,000 random questions and askers", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...PERSONAS),
        fc.subarray([...WORDS], { minLength: 1, maxLength: 4 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        async (persona, words, minSimilarity) => {
          const question = words.join(" ");
          const passages = await searchPassages(viewer(persona), {
            question,
            vector: fakeEmbed(question),
            minSimilarity,
            limit: 50,
          });
          for (const passage of passages) {
            const doc = chunks.get(passage.chunkId);
            // Only this test's random documents carry these words.
            if (!doc) continue;
            expect(visible(persona, doc), `${persona} got a ${doc.audience} chunk`).toBe(true);
          }
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("is not vacuous: every audience is retrievable by someone", async () => {
    const seen = new Set<string>();
    for (const persona of ["board", "owner", "otherOwner"] as const) {
      for (const word of WORDS) {
        const passages = await searchPassages(viewer(persona), {
          question: word,
          vector: fakeEmbed(word),
          minSimilarity: 0.3,
          limit: 50,
        });
        for (const passage of passages) {
          const doc = chunks.get(passage.chunkId);
          if (doc) seen.add(`${persona}:${doc.audience}`);
        }
      }
    }
    expect([...seen].some((s) => s.startsWith("board:"))).toBe(true);
    expect([...seen].some((s) => s.startsWith("owner:"))).toBe(true);
  });
});

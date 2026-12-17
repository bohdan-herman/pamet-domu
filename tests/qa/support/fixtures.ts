// Fixtures of the QA matrix: a fresh building per test file, so list counts,
// filters and pages see only the rows the file inserts. Rows are inserted
// as the database owner (bypassing RLS, like tests/support/world.ts); every
// read under test goes through the data layer as a real member.
import { randomUUID } from "node:crypto";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import { withClient, testDb } from "../../support/db";
import { randomHex } from "../../support/world";

export const QA_PERSONAS = ["board", "board2", "owner", "owner2", "outsiderBoard"] as const;
export type QaPersona = (typeof QA_PERSONAS)[number];

/** Display names with Czech diacritics: profiles copy auth_users.name (trigger). */
const NAMES: Record<QaPersona, string> = {
  board: "Jana Vlčková",
  board2: "Petr Šimek",
  owner: "Marie Kopecká-Dvořáčková",
  owner2: "Lukáš Navrátil",
  outsiderBoard: "Karel Cizí",
};

export interface QaBuilding {
  id: string;
  otherId: string; // a second building, run by outsiderBoard
  users: Record<QaPersona, string>;
  memberships: Record<QaPersona, string>;
  units: { u12: string; u7: string };
}

export async function createQaBuilding(): Promise<QaBuilding> {
  const users = Object.fromEntries(QA_PERSONAS.map((p) => [p, randomUUID()])) as Record<
    QaPersona,
    string
  >;
  const memberships = Object.fromEntries(QA_PERSONAS.map((p) => [p, randomUUID()])) as Record<
    QaPersona,
    string
  >;
  const b: QaBuilding = {
    id: randomUUID(),
    otherId: randomUUID(),
    users,
    memberships,
    units: { u12: randomUUID(), u7: randomUUID() },
  };
  await withClient(testDb().ownerUrl, async (c) => {
    await c.query("begin");
    for (const p of QA_PERSONAS) {
      await c.query(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
        users[p],
        NAMES[p],
        `${users[p]}@test.invalid`,
      ]);
    }
    await c.query(
      `insert into buildings (id, name, created_by_id) values ($1, 'QA dům', $2), ($3, 'QA cizí', $4)`,
      [b.id, users.board, b.otherId, users.outsiderBoard],
    );
    await c.query(
      `insert into units (id, building_id, label, share_numerator, share_denominator)
       values ($1, $3, '12', 25, 4850), ($2, $3, '7', 31, 4850)`,
      [b.units.u12, b.units.u7, b.id],
    );
    const roles: Record<QaPersona, ["board" | "owner", string]> = {
      board: ["board", b.id],
      board2: ["board", b.id],
      owner: ["owner", b.id],
      owner2: ["owner", b.id],
      outsiderBoard: ["board", b.otherId],
    };
    for (const p of QA_PERSONAS) {
      await c.query(
        `insert into memberships (id, building_id, user_id, role, status) values ($1, $2, $3, $4, 'active')`,
        [memberships[p], roles[p][1], users[p], roles[p][0]],
      );
    }
    await c.query(
      `insert into unit_owners (id, building_id, membership_id, unit_id)
       values (gen_random_uuid(), $1, $2, $3), (gen_random_uuid(), $1, $4, $5)`,
      [b.id, memberships.owner, b.units.u12, memberships.owner2, b.units.u7],
    );
    await c.query("commit");
  });
  return b;
}

/** The viewer requireMember() would build for a persona of the building. */
export function viewerOf(b: QaBuilding, persona: QaPersona): MemberViewer {
  const buildingId = persona === "outsiderBoard" ? b.otherId : b.id;
  const role = persona.toLowerCase().includes("board") ? "board" : "owner";
  return {
    userId: b.users[persona],
    email: `${b.users[persona]}@test.invalid`,
    name: NAMES[persona],
    buildingId,
    membershipId: b.memberships[persona],
    role,
    unitIds: persona === "owner" ? [b.units.u12] : persona === "owner2" ? [b.units.u7] : [],
    building: { id: buildingId, name: "QA", city: null, unitCount: 2, viewerBuildingCount: 1 },
    demo: null,
  };
}

export const boardOf = (b: QaBuilding, persona: "board" | "board2" = "board") =>
  viewerOf(b, persona) as BoardViewer;

/**
 * A forged viewer: the outsider's own user id claiming this building (what a
 * guard bug would hand the data layer). RLS alone must keep it out.
 */
export const forgedBoard = (b: QaBuilding) =>
  ({ ...viewerOf(b, "outsiderBoard"), buildingId: b.id }) as BoardViewer;

export interface DocInput {
  title: string;
  visibility?: "owners" | "board" | "unit";
  unit?: "u12" | "u7";
  published?: boolean;
  status?: "uploading" | "uploaded" | "processing" | "review" | "ready" | "failed";
  docType?: string;
  documentDate?: string | null;
  createdAt?: string;
  /** The text of its single page and chunk. */
  text?: string;
}

/** Inserts a document with one page and one chunk; returns its id. */
export async function insertDocument(b: QaBuilding, input: DocInput): Promise<string> {
  const id = randomUUID();
  const visibility = input.visibility ?? "owners";
  const status = input.status ?? "ready";
  const published = input.published ?? true;
  const text = input.text ?? "Čl. 1 obecný text";
  await withClient(testDb().ownerUrl, async (c) => {
    await c.query("begin");
    await c.query(
      `insert into documents (id, building_id, unit_id, title, visibility, published, status,
         doc_type, document_date, file_key, file_sha256, mime_type, size_bytes, page_count,
         uploaded_by_id, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'other')::doc_type, $9::date, $10, $11,
               'application/pdf', 1000, 1, $12, coalesce($13::timestamptz, now()))`,
      [
        id,
        b.id,
        visibility === "unit" ? b.units[input.unit ?? "u12"] : null,
        input.title,
        visibility,
        published,
        status,
        input.docType ?? null,
        input.documentDate ?? null,
        `b/${b.id}/d/${id}/v1.pdf`,
        randomHex(),
        b.users.board,
        input.createdAt ?? null,
      ],
    );
    if (status === "review" || status === "ready") {
      await c.query(
        `insert into document_pages (id, document_id, building_id, visibility, published,
           page_no, text, text_source, char_count)
         values (gen_random_uuid(), $1, $2, 'board', false, 1, $3, 'pdf_text', $4)`,
        [id, b.id, text, text.length],
      );
      await c.query(
        `insert into chunks (id, document_id, building_id, visibility, published, ordinal,
           page_from, page_to, char_start, char_end, heading, text, token_count, content_hash)
         values (gen_random_uuid(), $1, $2, 'board', false, 0, 1, 1, 0, $3, null, $4, 3, $5)`,
        [id, b.id, text.length, text, randomHex()],
      );
    }
    await c.query("commit");
  });
  return id;
}

/** Runs one owner statement (assertions and direct setup only). */
export const owner = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withClient(testDb().ownerUrl, (c) => c.query<T>(sql, params)).then((r) => r.rows);

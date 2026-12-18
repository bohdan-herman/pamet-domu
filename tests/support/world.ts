// A small, fixed world for database tests, inserted as the owner (which
// bypasses RLS). Building A has a board member, two owners (units 12 and 7)
// and a revoked owner; building B has its own board member; one user belongs
// nowhere. Building A holds four processed documents (M2): one published for
// all owners, one board-only, one letter for unit 12 and one unpublished,
// each with a page, a chunk and a done ingestion step. The unit-12 owner has
// one conversation (a question and an answer citing the owners' document)
// and one request to the board (M3) with her read state (M5); the board has
// published one announcement (M5) and has a draft one from an assistant
// (M6); the owner has connected an assistant to building A (M6). The
// owners' document also carries the
// M4 registers: a pending extracted field, a confirmed resolution, a
// confirmed inspection and an owner-visible deadline; the board-only
// document a contract and a queued batch item. Building B is a private demo
// copy (M7): its demo_copies row lists the other board member as a persona.
// Every id is fresh, so test files never collide.
import { randomBytes, randomUUID } from "node:crypto";
import type { ClientBase } from "pg";
import { testDb, withClient } from "./db";

export const PERSONAS = [
  "board",
  "owner",
  "otherOwner",
  "revoked",
  "otherBoard",
  "outsider",
] as const;
export type Persona = (typeof PERSONAS)[number];

export interface World {
  users: Record<Persona, string>;
  buildingA: string;
  buildingB: string;
  units: { a12: string; a7: string; b1: string };
  memberships: {
    board: string;
    owner: string;
    otherOwner: string;
    revoked: string;
    otherBoard: string;
  };
  ownerLink: string; // unit_owners: owner ↔ unit 12
  inviteA: string;
  auditA: string;
  session: string; // auth_sessions row of `owner`
  account: string; // auth_accounts row of `owner`
  verification: string;
  /** Documents of building A (all status `review`) and their children. */
  documents: { owners: string; board: string; unit12: string; unpublished: string };
  pages: Record<DocumentKind, string>;
  chunks: Record<DocumentKind, string>;
  ingestStep: string; // the `text` step of documents.owners
  aiCall: string; // a settled call of building A by the board member
  budgetCounter: string; // building A's month
  /** The owner's conversation in building A, with one question and its answer. */
  conversation: string;
  messages: { question: string; answer: string };
  /** The owner's request to the board in building A and its first message. */
  request: string;
  requestMessage: string;
  /** The owner's read state of her request (M5). */
  requestRead: string;
  /** The board's announcement in building A (M5). */
  announcement: string;
  /** A draft announcement in building A, left by the board's assistant (M6). */
  announcementDraft: string;
  /** The owner's connection of an assistant to building A (M6), client `oauth.clientId`. */
  mcpConnection: string;
  /** Building B's demo_copies row (M7). */
  demoCopy: string;
  /** M4 rows in building A (see the header). */
  registers: {
    field: string;
    resolution: string;
    contract: string;
    inspection: string;
    obligation: string;
    batchItem: string;
  };
  /** OAuth server rows (auth_oauth_*, auth_jwks), all owned by Better Auth. */
  oauth: {
    clientId: string; // auth_oauth_clients.client_id
    client: string;
    resource: string;
    clientResource: string;
    refreshToken: string;
    accessToken: string;
    consent: string;
    assertion: string;
    jwk: string;
  };
}

export const randomHex = (bytes = 32) => randomBytes(bytes).toString("hex");

export const DOCUMENT_KINDS = ["owners", "board", "unit12", "unpublished"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

const ids = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((key) => [key, randomUUID()])) as Record<K, string>;

export async function createWorld(): Promise<World> {
  const users = Object.fromEntries(PERSONAS.map((p) => [p, randomUUID()])) as Record<
    Persona,
    string
  >;
  const w = {
    users,
    buildingA: randomUUID(),
    buildingB: randomUUID(),
    units: { a12: randomUUID(), a7: randomUUID(), b1: randomUUID() },
    memberships: {
      board: randomUUID(),
      owner: randomUUID(),
      otherOwner: randomUUID(),
      revoked: randomUUID(),
      otherBoard: randomUUID(),
    },
    ownerLink: randomUUID(),
    inviteA: randomUUID(),
    auditA: randomUUID(),
    session: randomUUID(),
    account: randomUUID(),
    verification: randomUUID(),
    documents: ids(DOCUMENT_KINDS),
    pages: ids(DOCUMENT_KINDS),
    chunks: ids(DOCUMENT_KINDS),
    ingestStep: randomUUID(),
    aiCall: randomUUID(),
    budgetCounter: randomUUID(),
    conversation: randomUUID(),
    messages: { question: randomUUID(), answer: randomUUID() },
    request: randomUUID(),
    requestMessage: randomUUID(),
    requestRead: randomUUID(),
    announcement: randomUUID(),
    announcementDraft: randomUUID(),
    mcpConnection: randomUUID(),
    demoCopy: randomUUID(),
    registers: {
      field: randomUUID(),
      resolution: randomUUID(),
      contract: randomUUID(),
      inspection: randomUUID(),
      obligation: randomUUID(),
      batchItem: randomUUID(),
    },
    oauth: {
      clientId: `client-${randomHex(8)}`,
      client: randomUUID(),
      resource: randomUUID(),
      clientResource: randomUUID(),
      refreshToken: randomUUID(),
      accessToken: randomUUID(),
      consent: randomUUID(),
      assertion: randomUUID(),
      jwk: randomUUID(),
    },
  } satisfies World;

  await withClient(testDb().ownerUrl, async (c) => {
    await c.query("begin");
    for (const persona of PERSONAS) {
      await c.query(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
        users[persona],
        `Test ${persona}`,
        `${users[persona]}@test.invalid`,
      ]);
    }
    await c.query(
      `insert into buildings (id, name, created_by_id) values ($1, 'A', $2), ($3, 'B', $4)`,
      [w.buildingA, users.board, w.buildingB, users.otherBoard],
    );
    await c.query(
      `insert into units (id, building_id, label, share_numerator, share_denominator)
       values ($1, $4, '12', 25, 4850), ($2, $4, '7', 31, 4850), ($3, $5, '1', 1, 2)`,
      [w.units.a12, w.units.a7, w.units.b1, w.buildingA, w.buildingB],
    );
    const m = w.memberships;
    await c.query(
      `insert into memberships (id, building_id, user_id, role, status, revoked_at) values
         ($1, $6, $7, 'board', 'active', null),
         ($2, $6, $8, 'owner', 'active', null),
         ($3, $6, $9, 'owner', 'active', null),
         ($4, $6, $10, 'owner', 'revoked', now()),
         ($5, $11, $12, 'board', 'active', null)`,
      [
        m.board,
        m.owner,
        m.otherOwner,
        m.revoked,
        m.otherBoard,
        w.buildingA,
        users.board,
        users.owner,
        users.otherOwner,
        users.revoked,
        w.buildingB,
        users.otherBoard,
      ],
    );
    await c.query(
      `insert into unit_owners (id, building_id, membership_id, unit_id) values
         ($1, $2, $3, $4), (gen_random_uuid(), $2, $5, $6), (gen_random_uuid(), $2, $7, $6)`,
      [w.ownerLink, w.buildingA, m.owner, w.units.a12, m.otherOwner, w.units.a7, m.revoked],
    );
    await c.query(
      `insert into invites (id, building_id, unit_id, role, code_hash, expires_at, created_by_id)
       values ($1, $2, $3, 'owner', $4, now() + interval '7 days', $5)`,
      [w.inviteA, w.buildingA, w.units.a12, randomHex(), users.board],
    );
    await c.query(
      `insert into audit_log (id, building_id, actor_user_id, actor_kind, action)
       values ($1, $2, $3, 'user', 'building.create')`,
      [w.auditA, w.buildingA, users.board],
    );
    await c.query(
      `insert into auth_sessions (id, user_id, token, expires_at) values ($1, $2, $3, now() + interval '1 day')`,
      [w.session, users.owner, randomHex()],
    );
    await c.query(
      `insert into auth_accounts (id, user_id, account_id, provider_id, password)
       values ($1, $2, $3, 'credential', 'salt:hash')`,
      [w.account, users.owner, users.owner],
    );
    await c.query(
      `insert into auth_verifications (id, identifier, value, expires_at)
       values ($1, $2, 'v', now() + interval '1 day')`,
      [w.verification, randomUUID()],
    );
    const o = w.oauth;
    const resourceUrl = `https://test.invalid/mcp/${o.resource}`;
    await c.query(
      `insert into auth_oauth_clients (id, client_id, redirect_uris, user_id) values ($1, $2, $3, $4)`,
      [o.client, o.clientId, ["https://client.test.invalid/callback"], users.owner],
    );
    await c.query(
      `insert into auth_oauth_resources (id, identifier, name, allowed_scopes) values ($1, $2, 'MCP', $3)`,
      [o.resource, resourceUrl, ["buildings:read"]],
    );
    await c.query(
      `insert into auth_oauth_client_resources (id, client_id, resource_id) values ($1, $2, $3)`,
      [o.clientResource, o.clientId, resourceUrl],
    );
    await c.query(
      `insert into auth_oauth_refresh_tokens (id, token, client_id, user_id, expires_at, created_at, scopes)
       values ($1, $2, $3, $4, now() + interval '1 day', now(), $5)`,
      [o.refreshToken, randomHex(), o.clientId, users.owner, ["buildings:read"]],
    );
    await c.query(
      `insert into auth_oauth_access_tokens (id, token, client_id, user_id, refresh_id, expires_at, created_at, scopes)
       values ($1, $2, $3, $4, $5, now() + interval '1 hour', now(), $6)`,
      [o.accessToken, randomHex(), o.clientId, users.owner, o.refreshToken, ["buildings:read"]],
    );
    await c.query(
      `insert into auth_oauth_consents (id, client_id, user_id, reference_id, scopes, created_at, updated_at)
       values ($1, $2, $3, $4, $5, now(), now())`,
      [o.consent, o.clientId, users.owner, w.buildingA, ["buildings:read"]],
    );
    await c.query(
      `insert into auth_oauth_client_assertions (id, expires_at) values ($1, now() + interval '5 minutes')`,
      [o.assertion],
    );
    // Expired long ago, so Better Auth never picks this placeholder to sign
    // or publish (a live one breaks every later token in the database).
    await c.query(
      `insert into auth_jwks (id, public_key, private_key, created_at, expires_at)
       values ($1, '{}', 'encrypted', '2000-01-01', '2000-01-02')`,
      [o.jwk],
    );
    await insertDocuments(c, w);
    await insertAsk(c, w);
    await insertRegisters(c, w);
    await c.query("commit");
  });
  return w;
}

/** The documents of building A with one page and one chunk each (owner role). */
async function insertDocuments(c: ClientBase, w: World): Promise<void> {
  const audience: Record<DocumentKind, [string, string | null, boolean]> = {
    owners: ["owners", null, true],
    board: ["board", null, false],
    unit12: ["unit", w.units.a12, true],
    unpublished: ["owners", null, false],
  };
  for (const kind of DOCUMENT_KINDS) {
    const id = w.documents[kind];
    const [visibility, unitId, published] = audience[kind];
    await c.query(
      `insert into documents (id, building_id, unit_id, title, visibility, published, status,
         file_key, file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
       values ($1, $2, $3, $4, $5, $6, 'review', $7, $8, 'application/pdf', 1000, 1, $9)`,
      [
        id,
        w.buildingA,
        unitId,
        `Document ${kind}`,
        visibility,
        published,
        `b/${w.buildingA}/d/${id}/v1.pdf`,
        randomHex(),
        w.users.board,
      ],
    );
    // The trigger copies building, visibility, unit and publication.
    await c.query(
      `insert into document_pages (id, document_id, building_id, visibility, published,
         page_no, text, text_source, char_count)
       values ($1, $2, $3, 'board', false, 1, 'Čl. 1 canary text', 'pdf_text', 17)`,
      [w.pages[kind], id, w.buildingA],
    );
    await c.query(
      `insert into chunks (id, document_id, building_id, visibility, published, ordinal,
         page_from, page_to, char_start, char_end, heading, text, token_count, content_hash)
       values ($1, $2, $3, 'board', false, 0, 1, 1, 0, 17, 'Čl. 1', 'canary text', 3, $4)`,
      [w.chunks[kind], id, w.buildingA, randomHex()],
    );
  }
  await c.query(
    `insert into ingest_steps (id, document_id, building_id, content_version, step, status,
       attempts, run_id, started_at, finished_at)
     values ($1, $2, $3, 1, 'text', 'done', 1, gen_random_uuid(), now(), now())`,
    [w.ingestStep, w.documents.owners, w.buildingA],
  );
  await c.query(
    `insert into ai_calls (id, building_id, user_id, purpose, model, prompt_version, status,
       reserved_micro_usd, cost_micro_usd, idempotency_key)
     values ($1, $2, $3, 'classify', 'claude-haiku-5-5', 'classify.v1', 'settled', 5000, 120, $4)`,
    [w.aiCall, w.buildingA, w.users.board, `world:${w.aiCall}`],
  );
  await c.query(
    `insert into budget_counters (id, scope, building_id, period_start, limit_micro_usd)
     values ($1, 'building_month', $2, date_trunc('month', now())::date, 2000000)`,
    [w.budgetCounter, w.buildingA],
  );
}

/** The owner's conversation and request in building A (owner role). */
async function insertAsk(c: ClientBase, w: World): Promise<void> {
  await c.query(
    `insert into conversations (id, building_id, user_id, title, turn_count)
     values ($1, $2, $3, 'Question', 1)`,
    [w.conversation, w.buildingA, w.users.owner],
  );
  const citation = {
    n: 1,
    chunkId: w.chunks.owners,
    documentId: w.documents.owners,
    title: "Document owners",
    documentDate: null,
    heading: "Čl. 1",
    page: 1,
    charStart: 6,
    charEnd: 17,
    quote: "canary text",
    visibility: "owners",
    unitLabel: null,
    superseded: false,
  };
  await c.query(
    `insert into messages (id, conversation_id, building_id, user_id, role, status, content,
       idempotency_key)
     values ($1, $2, $3, $4, 'user', 'complete', 'Question?', gen_random_uuid())`,
    [w.messages.question, w.conversation, w.buildingA, w.users.owner],
  );
  await c.query(
    `insert into messages (id, conversation_id, building_id, user_id, role, status, content,
       citations, cited_document_ids, created_at)
     values ($1, $2, $3, $4, 'assistant', 'complete', 'Answer.', $5, $6,
             now() + interval '1 millisecond')`,
    [
      w.messages.answer,
      w.conversation,
      w.buildingA,
      w.users.owner,
      JSON.stringify([citation]),
      [w.documents.owners],
    ],
  );
  await c.query(
    `insert into requests (id, building_id, author_id, subject, from_message_id, idempotency_key)
     values ($1, $2, $3, 'Question?', $4, gen_random_uuid())`,
    [w.request, w.buildingA, w.users.owner, w.messages.question],
  );
  // The message trigger marks the thread read for its sender; the row
  // exists first so its id is known.
  await c.query(
    `insert into request_reads (id, building_id, request_id, user_id) values ($1, $2, $3, $4)`,
    [w.requestRead, w.buildingA, w.request, w.users.owner],
  );
  await c.query(
    `insert into request_messages (id, request_id, building_id, author_id, body)
     values ($1, $2, $3, $4, 'Question?')`,
    [w.requestMessage, w.request, w.buildingA, w.users.owner],
  );
  await c.query(
    `insert into announcements (id, building_id, author_id, title, body)
     values ($1, $2, $3, 'Odečty vodoměrů', 'Ve čtvrtek od 8 do 12 h.')`,
    [w.announcement, w.buildingA, w.users.board],
  );
  await c.query(
    `insert into announcements (id, building_id, author_id, title, body, status)
     values ($1, $2, $3, 'Úklid sklepa', 'Návrh od asistenta.', 'draft')`,
    [w.announcementDraft, w.buildingA, w.users.board],
  );
  await c.query(
    `insert into mcp_connections (id, building_id, user_id, client_id, client_name, scopes)
     values ($1, $2, $3, $4, 'Claude', $5)`,
    [w.mcpConnection, w.buildingA, w.users.owner, w.oauth.clientId, ["documents:read"]],
  );
  await c.query(
    `insert into demo_copies (id, building_id, personas, expires_at)
     values ($1, $2, $3, now() + interval '1 day')`,
    [w.demoCopy, w.buildingB, JSON.stringify([{ key: "marek", userId: w.users.otherBoard }])],
  );
}

/** The M4 rows (owner role; the triggers copy visibility from the document). */
async function insertRegisters(c: ClientBase, w: World): Promise<void> {
  const r = w.registers;
  await c.query(
    `insert into extracted_fields (id, document_id, building_id, entity_type, entity_key, ordinal,
       field_key, value_json, quote, page_no, verification, verify_detail)
     values ($1, $2, $3, 'resolution', 'resolution:1', 0, 'resolution.number', '"1"',
             'canary text', 1, 'verified_exact', 'quote_exact')`,
    [r.field, w.documents.owners, w.buildingA],
  );
  await c.query(
    `insert into resolutions (id, building_id, document_id, visibility, published, entity_key,
       meeting_date, number, title, text, outcome, topic, review_status)
     values ($1, $2, $3, 'board', false, 'resolution:1', '2025-05-18', '1', 'Canary',
             'canary text', 'adopted', 'pets', 'confirmed')`,
    [r.resolution, w.buildingA, w.documents.owners],
  );
  await c.query(
    `insert into contracts (id, building_id, document_id, entity_key, counterparty_name,
       end_date, notice_period_amount, notice_period_unit, auto_renewal, next_notice_on)
     values ($1, $2, $3, 'contract', 'Canary s.r.o.', '2027-03-31', 3, 'months', true,
             '2026-12-31')`,
    [r.contract, w.buildingA, w.documents.board],
  );
  await c.query(
    `insert into inspections (id, building_id, document_id, visibility, published, entity_key,
       equipment, performed_on, result, next_due_on, review_status)
     values ($1, $2, $3, 'board', false, 'inspection', 'gas', '2025-11-18', 'pass',
             '2026-11-18', 'confirmed')`,
    [r.inspection, w.buildingA, w.documents.owners],
  );
  await c.query(
    `insert into obligations (id, building_id, document_id, entity_key, source, title, due_on,
       visibility, review_status, page_no)
     values ($1, $2, $3, 'inspection:due', 'inspection_due', 'gas', '2026-11-18', 'owners',
             'confirmed', 1)`,
    [r.obligation, w.buildingA, w.documents.owners],
  );
  await c.query(
    `insert into batch_items (id, building_id, document_id, content_version, ai_call_id,
       actor_user_id)
     values ($1, $2, $3, 1, gen_random_uuid(), $4)`,
    [r.batchItem, w.buildingA, w.documents.board, w.users.board],
  );
}

// ADR 0004 T1 — the policy matrix, as data. For every table in `public` and
// every operation it names the actors that may perform it on a row of
// building A (see tests/support/world.ts); everyone else must be refused.
// policy-matrix.test.ts runs each cell against real Postgres and fails when a
// table in the database has no entry here.
import { randomUUID } from "node:crypto";
import { randomHex, type Persona, type World } from "../support/world";

/** Personas act as app_user with a signed user context; the rest are special. */
export type Actor = Persona | "job" | "anonymous" | "authSvc";
export const ACTORS: readonly Actor[] = [
  "board",
  "owner",
  "otherOwner",
  "revoked",
  "otherBoard",
  "outsider",
  "job",
  "anonymous",
  "authSvc",
];

export const OPERATIONS = ["select", "insert", "update", "delete"] as const;
export type Operation = (typeof OPERATIONS)[number];

export interface Statement {
  sql: string;
  params: unknown[];
}

type Build = (w: World, actorUserId: string) => Statement;

export interface TableEntry {
  statements: Record<Operation, Build>;
  allow: Partial<Record<Operation, readonly Actor[]>>;
}

const s = (sql: string, ...params: unknown[]): Statement => ({ sql, params });
const AUTH_ONLY = { select: ["authSvc"], insert: ["authSvc"], update: ["authSvc"], delete: ["authSvc"] } as const;
const MEMBERS = ["board", "owner", "otherOwner"] as const;

export const POLICY_MATRIX: Record<string, TableEntry> = {
  // ─── identity (Better Auth, role auth_svc only) ───
  auth_users: {
    statements: {
      select: (w) => s("select id from auth_users where id = $1", w.users.owner),
      insert: () => s("insert into auth_users (name, email) values ('x', $1)", `${randomUUID()}@test.invalid`),
      update: (w) => s("update auth_users set name = name where id = $1", w.users.owner),
      delete: (w) => s("delete from auth_users where id = $1", w.users.outsider),
    },
    allow: AUTH_ONLY,
  },
  auth_sessions: {
    statements: {
      select: (w) => s("select id from auth_sessions where id = $1", w.session),
      insert: (w) =>
        s("insert into auth_sessions (user_id, token, expires_at) values ($1, $2, now())", w.users.owner, randomHex()),
      update: (w) => s("update auth_sessions set expires_at = expires_at where id = $1", w.session),
      delete: (w) => s("delete from auth_sessions where id = $1", w.session),
    },
    allow: AUTH_ONLY,
  },
  auth_accounts: {
    statements: {
      select: (w) => s("select id from auth_accounts where id = $1", w.account),
      insert: (w) =>
        s(
          "insert into auth_accounts (user_id, account_id, provider_id) values ($1, $2, 'credential')",
          w.users.outsider,
          randomUUID(),
        ),
      update: (w) => s("update auth_accounts set password = password where id = $1", w.account),
      delete: (w) => s("delete from auth_accounts where id = $1", w.account),
    },
    allow: AUTH_ONLY,
  },
  auth_verifications: {
    statements: {
      select: (w) => s("select id from auth_verifications where id = $1", w.verification),
      insert: () =>
        s("insert into auth_verifications (identifier, value, expires_at) values ($1, 'v', now())", randomUUID()),
      update: (w) => s("update auth_verifications set value = value where id = $1", w.verification),
      delete: (w) => s("delete from auth_verifications where id = $1", w.verification),
    },
    allow: AUTH_ONLY,
  },
  // ─── OAuth server for MCP (Better Auth oauth-provider + jwt, auth_svc only) ───
  auth_oauth_clients: {
    statements: {
      select: (w) => s("select id from auth_oauth_clients where id = $1", w.oauth.client),
      insert: () =>
        s("insert into auth_oauth_clients (client_id, redirect_uris) values ($1, '{}')", randomUUID()),
      update: (w) => s("update auth_oauth_clients set name = name where id = $1", w.oauth.client),
      delete: (w) => s("delete from auth_oauth_clients where id = $1", w.oauth.client),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_resources: {
    statements: {
      select: (w) => s("select id from auth_oauth_resources where id = $1", w.oauth.resource),
      insert: () =>
        s("insert into auth_oauth_resources (identifier, name) values ($1, 'x')", `https://${randomUUID()}.test.invalid/mcp`),
      update: (w) => s("update auth_oauth_resources set name = name where id = $1", w.oauth.resource),
      delete: (w) => s("delete from auth_oauth_resources where id = $1", w.oauth.resource),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_client_resources: {
    statements: {
      select: (w) => s("select id from auth_oauth_client_resources where id = $1", w.oauth.clientResource),
      insert: (w) =>
        s(
          "insert into auth_oauth_client_resources (client_id, resource_id) select client_id, $2 from auth_oauth_clients where id = $1",
          w.oauth.client,
          `https://test.invalid/mcp/${w.oauth.resource}`,
        ),
      update: (w) =>
        s("update auth_oauth_client_resources set metadata = metadata where id = $1", w.oauth.clientResource),
      delete: (w) => s("delete from auth_oauth_client_resources where id = $1", w.oauth.clientResource),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_refresh_tokens: {
    statements: {
      select: (w) => s("select id from auth_oauth_refresh_tokens where id = $1", w.oauth.refreshToken),
      insert: (w) =>
        s(
          "insert into auth_oauth_refresh_tokens (token, client_id, user_id, expires_at, created_at, scopes) values ($1, $2, $3, now(), now(), '{}')",
          randomHex(),
          w.oauth.clientId,
          w.users.owner,
        ),
      update: (w) => s("update auth_oauth_refresh_tokens set revoked = revoked where id = $1", w.oauth.refreshToken),
      delete: (w) => s("delete from auth_oauth_refresh_tokens where id = $1", w.oauth.refreshToken),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_access_tokens: {
    statements: {
      select: (w) => s("select id from auth_oauth_access_tokens where id = $1", w.oauth.accessToken),
      insert: (w) =>
        s(
          "insert into auth_oauth_access_tokens (token, client_id, expires_at, created_at, scopes) values ($1, $2, now(), now(), '{}')",
          randomHex(),
          w.oauth.clientId,
        ),
      update: (w) => s("update auth_oauth_access_tokens set revoked = revoked where id = $1", w.oauth.accessToken),
      delete: (w) => s("delete from auth_oauth_access_tokens where id = $1", w.oauth.accessToken),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_consents: {
    statements: {
      select: (w) => s("select id from auth_oauth_consents where id = $1", w.oauth.consent),
      insert: (w) =>
        s(
          "insert into auth_oauth_consents (client_id, user_id, scopes, created_at, updated_at) values ($1, $2, '{}', now(), now())",
          w.oauth.clientId,
          w.users.owner,
        ),
      update: (w) => s("update auth_oauth_consents set scopes = scopes where id = $1", w.oauth.consent),
      delete: (w) => s("delete from auth_oauth_consents where id = $1", w.oauth.consent),
    },
    allow: AUTH_ONLY,
  },
  auth_oauth_client_assertions: {
    statements: {
      select: (w) => s("select id from auth_oauth_client_assertions where id = $1", w.oauth.assertion),
      insert: () => s("insert into auth_oauth_client_assertions (id, expires_at) values ($1, now())", randomUUID()),
      update: (w) =>
        s("update auth_oauth_client_assertions set expires_at = expires_at where id = $1", w.oauth.assertion),
      delete: (w) => s("delete from auth_oauth_client_assertions where id = $1", w.oauth.assertion),
    },
    allow: AUTH_ONLY,
  },
  auth_jwks: {
    statements: {
      select: (w) => s("select id from auth_jwks where id = $1", w.oauth.jwk),
      insert: () => s("insert into auth_jwks (public_key, private_key, created_at) values ('{}', 'x', now())"),
      update: (w) => s("update auth_jwks set alg = alg where id = $1", w.oauth.jwk),
      delete: (w) => s("delete from auth_jwks where id = $1", w.oauth.jwk),
    },
    allow: AUTH_ONLY,
  },
  _prisma_migrations: {
    statements: {
      select: () => s("select id from _prisma_migrations limit 1"),
      insert: () =>
        s("insert into _prisma_migrations (id, checksum, migration_name) values ($1, 'x', 'x')", randomUUID()),
      update: () => s("update _prisma_migrations set logs = logs"),
      delete: () => s("delete from _prisma_migrations"),
    },
    allow: {},
  },

  // ─── people and buildings ───
  profiles: {
    statements: {
      select: (w) => s("select id from profiles where id = $1", w.users.owner),
      insert: (w) => s("insert into profiles (id, display_name, email) values ($1, 'x', 'x')", w.users.outsider),
      update: (w) => s("update profiles set display_name = display_name where id = $1", w.users.owner),
      delete: (w) => s("delete from profiles where id = $1", w.users.owner),
    },
    allow: { select: ["board", "owner"] },
  },
  buildings: {
    statements: {
      select: (w) => s("select id from buildings where id = $1", w.buildingA),
      insert: () => s("insert into buildings (name) values ('x')"),
      update: (w) => s("update buildings set name = name where id = $1", w.buildingA),
      delete: (w) => s("delete from buildings where id = $1", w.buildingA),
    },
    allow: { select: MEMBERS },
  },
  units: {
    statements: {
      select: (w) => s("select id from units where id = $1", w.units.a12),
      insert: (w) =>
        s(
          "insert into units (building_id, label, share_numerator, share_denominator) values ($1, $2, 1, 100)",
          w.buildingA,
          randomHex(4),
        ),
      update: (w) => s("update units set label = label where id = $1", w.units.a12),
      delete: (w) => s("delete from units where id = $1", w.units.a12),
    },
    allow: { select: MEMBERS, insert: ["board"] },
  },
  memberships: {
    statements: {
      select: (w) => s("select id from memberships where id = $1", w.memberships.owner),
      insert: (w) =>
        s(
          "insert into memberships (building_id, user_id, role) values ($1, $2, 'owner')",
          w.buildingA,
          w.users.outsider,
        ),
      update: (w) => s("update memberships set role = role where id = $1", w.memberships.owner),
      delete: (w) => s("delete from memberships where id = $1", w.memberships.owner),
    },
    allow: { select: ["board", "owner"], update: ["board"] },
  },
  unit_owners: {
    statements: {
      select: (w) => s("select id from unit_owners where id = $1", w.ownerLink),
      insert: (w) =>
        s(
          "insert into unit_owners (building_id, membership_id, unit_id) values ($1, $2, $3)",
          w.buildingA,
          w.memberships.otherOwner,
          w.units.a12,
        ),
      update: (w) => s("update unit_owners set unit_id = unit_id where id = $1", w.ownerLink),
      delete: (w) => s("delete from unit_owners where id = $1", w.ownerLink),
    },
    allow: { select: ["board", "owner"], delete: ["board"] },
  },
  invites: {
    statements: {
      select: (w) => s("select id from invites where id = $1", w.inviteA),
      // created_by_id is the actor itself, so only the policy can refuse it.
      insert: (w, actor) =>
        s(
          `insert into invites (building_id, role, code_hash, expires_at, created_by_id)
           values ($1, 'owner', $2, now() + interval '1 day', $3)`,
          w.buildingA,
          randomHex(),
          actor,
        ),
      update: (w) => s("update invites set revoked_at = now() where id = $1", w.inviteA),
      delete: (w) => s("delete from invites where id = $1", w.inviteA),
    },
    allow: { select: ["board"], insert: ["board"], update: ["board"] },
  },
  audit_log: {
    statements: {
      select: (w) => s("select id from audit_log where id = $1", w.auditA),
      insert: (w, actor) =>
        s(
          "insert into audit_log (building_id, actor_user_id, actor_kind, action) values ($1, $2, 'user', 'x.y')",
          w.buildingA,
          actor,
        ),
      update: (w) => s("update audit_log set action = action where id = $1", w.auditA),
      delete: (w) => s("delete from audit_log where id = $1", w.auditA),
    },
    allow: { select: ["board"] },
  },

  // ─── documents and ingestion (M2) ───
  // documents.owners is published for all owners, so every member reads it
  // and its children; writes are the board's; nobody deletes (soft delete).
  documents: {
    statements: {
      select: (w) => s("select id from documents where id = $1", w.documents.owners),
      // uploaded_by_id is the actor itself, so only the policy can refuse it.
      insert: (w, actor) => {
        const id = randomUUID();
        return s(
          `insert into documents (id, building_id, title, visibility, file_key, file_sha256,
             mime_type, size_bytes, uploaded_by_id)
           values ($1, $2, 'x', 'board', $3, $4, 'application/pdf', 10, $5)`,
          id,
          w.buildingA,
          `b/${w.buildingA}/d/${id}/v1.pdf`,
          randomHex(),
          actor,
        );
      },
      update: (w) => s("update documents set title = title where id = $1", w.documents.owners),
      delete: (w) => s("delete from documents where id = $1", w.documents.owners),
    },
    allow: { select: MEMBERS, insert: ["board"], update: ["board"] },
  },
  document_pages: {
    statements: {
      select: (w) => s("select id from document_pages where id = $1", w.pages.owners),
      insert: (w) =>
        s(
          `insert into document_pages (document_id, building_id, visibility, published, page_no,
             text, text_source, char_count)
           values ($1, $2, 'owners', true, 2, 'x', 'pdf_text', 1)`,
          w.documents.owners,
          w.buildingA,
        ),
      update: (w) => s("update document_pages set text = text where id = $1", w.pages.owners),
      delete: (w) => s("delete from document_pages where id = $1", w.pages.owners),
    },
    allow: { select: MEMBERS, insert: ["board"], delete: ["board"] },
  },
  chunks: {
    statements: {
      select: (w) => s("select id from chunks where id = $1", w.chunks.owners),
      insert: (w) =>
        s(
          `insert into chunks (document_id, building_id, visibility, published, ordinal, page_from,
             page_to, char_start, char_end, text, token_count, content_hash)
           values ($1, $2, 'owners', true, 1, 1, 1, 0, 1, 'x', 1, $3)`,
          w.documents.owners,
          w.buildingA,
          randomHex(),
        ),
      // Only the supersession flag is writable (M4.7); text is never updated.
      update: (w) => s("update chunks set superseded = superseded where id = $1", w.chunks.owners),
      delete: (w) => s("delete from chunks where id = $1", w.chunks.owners),
    },
    allow: { select: MEMBERS, insert: ["board"], update: ["board"], delete: ["board"] },
  },
  ingest_steps: {
    statements: {
      select: (w) => s("select id from ingest_steps where id = $1", w.ingestStep),
      insert: (w) =>
        s(
          `insert into ingest_steps (document_id, building_id, content_version, step, run_id)
           values ($1, $2, 1, 'classify', gen_random_uuid())`,
          w.documents.owners,
          w.buildingA,
        ),
      update: (w) => s("update ingest_steps set attempts = attempts where id = $1", w.ingestStep),
      delete: (w) => s("delete from ingest_steps where id = $1", w.ingestStep),
    },
    allow: { select: ["board"], insert: ["board"], update: ["board"] },
  },
  // Written only by the security-definer budget functions.
  ai_calls: {
    statements: {
      select: (w) => s("select id from ai_calls where id = $1", w.aiCall),
      insert: (w, actor) =>
        s(
          `insert into ai_calls (building_id, user_id, purpose, model, prompt_version,
             reserved_micro_usd, idempotency_key)
           values ($1, $2, 'chat', 'm', 'v', 1, $3)`,
          w.buildingA,
          actor,
          randomUUID(),
        ),
      update: (w) => s("update ai_calls set cost_micro_usd = 0 where id = $1", w.aiCall),
      delete: (w) => s("delete from ai_calls where id = $1", w.aiCall),
    },
    allow: { select: ["board"] },
  },
  budget_counters: {
    statements: {
      select: (w) => s("select id from budget_counters where id = $1", w.budgetCounter),
      insert: (w) =>
        s(
          `insert into budget_counters (scope, building_id, period_start, limit_micro_usd)
           values ('building_month', $1, '2001-01-01', 1)`,
          w.buildingA,
        ),
      update: (w) =>
        s("update budget_counters set spent_micro_usd = 0 where id = $1", w.budgetCounter),
      delete: (w) => s("delete from budget_counters where id = $1", w.budgetCounter),
    },
    allow: { select: ["board"] },
  },

  // ─── ask (M3): private to their user; requests to the author and the board ───
  conversations: {
    statements: {
      select: (w) => s("select id from conversations where id = $1", w.conversation),
      insert: (w, actor) =>
        s(
          "insert into conversations (building_id, user_id, title) values ($1, $2, 'x')",
          w.buildingA,
          actor,
        ),
      update: (w) => s("update conversations set title = title where id = $1", w.conversation),
      delete: (w) => s("delete from conversations where id = $1", w.conversation),
    },
    allow: { select: ["owner"], insert: MEMBERS, update: ["owner"] },
  },
  messages: {
    statements: {
      select: (w) => s("select id from messages where id = $1", w.messages.answer),
      insert: (w, actor) =>
        s(
          `insert into messages (conversation_id, building_id, user_id, role, content, idempotency_key)
           values ($1, $2, $3, 'user', 'x', $4)`,
          w.conversation,
          w.buildingA,
          actor,
          randomUUID(),
        ),
      update: (w) => s("update messages set content = content where id = $1", w.messages.answer),
      delete: (w) => s("delete from messages where id = $1", w.messages.answer),
    },
    allow: { select: ["owner"], insert: ["owner"] },
  },
  requests: {
    statements: {
      select: (w) => s("select id from requests where id = $1", w.request),
      insert: (w, actor) =>
        s(
          `insert into requests (building_id, author_id, subject, idempotency_key)
           values ($1, $2, 'x', $3)`,
          w.buildingA,
          actor,
          randomUUID(),
        ),
      update: (w) => s("update requests set status = status where id = $1", w.request),
      delete: (w) => s("delete from requests where id = $1", w.request),
    },
    allow: { select: ["board", "owner"], insert: MEMBERS, update: ["board"] },
  },
  request_messages: {
    statements: {
      select: (w) => s("select id from request_messages where id = $1", w.requestMessage),
      insert: (w, actor) =>
        s(
          `insert into request_messages (request_id, building_id, author_id, body, is_board_reply)
           values ($1, $2, $3, 'x', $4)`,
          w.request,
          w.buildingA,
          actor,
          actor === w.users.board || actor === w.users.otherBoard,
        ),
      update: (w) =>
        s("update request_messages set body = body where id = $1", w.requestMessage),
      delete: (w) => s("delete from request_messages where id = $1", w.requestMessage),
    },
    allow: { select: ["board", "owner"], insert: ["board", "owner"] },
  },

  // ─── inbox (M5): own read state; announcements for every member ───
  request_reads: {
    statements: {
      select: (w) => s("select id from request_reads where id = $1", w.requestRead),
      // The owner already has a row: her insert becomes the update.
      insert: (w, actor) =>
        s(
          `insert into request_reads (building_id, request_id, user_id) values ($1, $2, $3)
           on conflict (request_id, user_id) do update set read_at = excluded.read_at`,
          w.buildingA,
          w.request,
          actor,
        ),
      update: (w) => s("update request_reads set read_at = read_at where id = $1", w.requestRead),
      delete: (w) => s("delete from request_reads where id = $1", w.requestRead),
    },
    allow: { select: ["owner"], insert: ["board", "owner"], update: ["owner"] },
  },
  announcements: {
    statements: {
      select: (w) => s("select id from announcements where id = $1", w.announcement),
      insert: (w, actor) =>
        s(
          "insert into announcements (building_id, author_id, title, body) values ($1, $2, 'x', 'x')",
          w.buildingA,
          actor,
        ),
      update: (w) => s("update announcements set title = title where id = $1", w.announcement),
      delete: (w) => s("delete from announcements where id = $1", w.announcement),
    },
    // w.announcement is published: nobody changes or deletes it (drafts: tests/db/mcp.test.ts).
    allow: { select: MEMBERS, insert: ["board"] },
  },

  // ─── MCP (M6): a member's own connections of assistants ───
  mcp_connections: {
    statements: {
      select: (w) => s("select id from mcp_connections where id = $1", w.mcpConnection),
      // user_id is the actor itself, so only membership of building A decides.
      insert: (w, actor) =>
        s(
          `insert into mcp_connections (building_id, user_id, client_id, scopes)
           values ($1, $2, $3, '{documents:read}')`,
          w.buildingA,
          actor,
          `client-${randomHex(8)}`,
        ),
      update: (w) =>
        s("update mcp_connections set last_used_at = now() where id = $1", w.mcpConnection),
      delete: (w) => s("delete from mcp_connections where id = $1", w.mcpConnection),
    },
    allow: { select: ["owner"], insert: MEMBERS, update: ["owner"] },
  },

  // ─── extraction and registers (M4) ───
  // Fields are the board's working material; resolutions and inspections
  // follow the document's audience once confirmed; deadlines reach owners
  // only when marked for them; contracts and batch items are board-only.
  extracted_fields: {
    statements: {
      select: (w) => s("select id from extracted_fields where id = $1", w.registers.field),
      insert: (w) =>
        s(
          `insert into extracted_fields (document_id, building_id, entity_type, entity_key, ordinal,
             field_key, value_json, verification, verify_detail)
           values ($1, $2, 'obligation', $3, 0, 'defect.description', '"x"', 'unverified', 'judgement')`,
          w.documents.owners,
          w.buildingA,
          `defect:${randomHex(4)}`,
        ),
      update: (w) =>
        s("update extracted_fields set verify_detail = verify_detail where id = $1", w.registers.field),
      delete: (w) => s("delete from extracted_fields where id = $1", w.registers.field),
    },
    allow: { select: ["board"], insert: ["board"], update: ["board"], delete: ["board"] },
  },
  resolutions: {
    statements: {
      select: (w) => s("select id from resolutions where id = $1", w.registers.resolution),
      insert: (w) =>
        s(
          `insert into resolutions (building_id, document_id, visibility, published, entity_key,
             number, title, text)
           values ($1, $2, 'board', false, $3, '9', 'x', 'x')`,
          w.buildingA,
          w.documents.owners,
          `resolution:${randomHex(4)}`,
        ),
      update: (w) =>
        s("update resolutions set review_status = review_status where id = $1", w.registers.resolution),
      delete: (w) => s("delete from resolutions where id = $1", w.registers.resolution),
    },
    allow: { select: MEMBERS, insert: ["board"], update: ["board"], delete: ["board"] },
  },
  contracts: {
    statements: {
      select: (w) => s("select id from contracts where id = $1", w.registers.contract),
      insert: (w) =>
        s(
          `insert into contracts (building_id, document_id, entity_key, counterparty_name)
           values ($1, $2, $3, 'x')`,
          w.buildingA,
          w.documents.board,
          `contract:${randomHex(4)}`,
        ),
      update: (w) =>
        s("update contracts set review_status = review_status where id = $1", w.registers.contract),
      delete: (w) => s("delete from contracts where id = $1", w.registers.contract),
    },
    allow: { select: ["board"], insert: ["board"], update: ["board"], delete: ["board"] },
  },
  inspections: {
    statements: {
      select: (w) => s("select id from inspections where id = $1", w.registers.inspection),
      insert: (w) =>
        s(
          `insert into inspections (building_id, document_id, visibility, published, entity_key,
             equipment, performed_on)
           values ($1, $2, 'board', false, $3, 'lift', '2025-01-01')`,
          w.buildingA,
          w.documents.owners,
          `inspection:${randomHex(4)}`,
        ),
      update: (w) =>
        s("update inspections set review_status = review_status where id = $1", w.registers.inspection),
      delete: (w) => s("delete from inspections where id = $1", w.registers.inspection),
    },
    allow: { select: MEMBERS, insert: ["board"], update: ["board"], delete: ["board"] },
  },
  obligations: {
    statements: {
      select: (w) => s("select id from obligations where id = $1", w.registers.obligation),
      insert: (w, actor) =>
        s(
          `insert into obligations (building_id, source, title, due_on, review_status, created_by_id)
           values ($1, 'manual', 'x', '2027-01-01', 'confirmed', $2)`,
          w.buildingA,
          actor,
        ),
      update: (w) => s("update obligations set title = title where id = $1", w.registers.obligation),
      delete: (w) => s("delete from obligations where id = $1", w.registers.obligation),
    },
    allow: { select: MEMBERS, insert: ["board"], update: ["board"], delete: ["board"] },
  },
  batch_items: {
    statements: {
      select: (w) => s("select id from batch_items where id = $1", w.registers.batchItem),
      insert: (w, actor) =>
        s(
          `insert into batch_items (building_id, document_id, content_version, ai_call_id, actor_user_id)
           values ($1, $2, $3, gen_random_uuid(), $4)`,
          w.buildingA,
          w.documents.board,
          2 + Math.floor(Math.random() * 1_000_000),
          actor,
        ),
      update: (w) =>
        s("update batch_items set last_error = last_error where id = $1", w.registers.batchItem),
      delete: (w) => s("delete from batch_items where id = $1", w.registers.batchItem),
    },
    allow: { select: ["board"], insert: ["board"], update: ["board"], delete: ["board"] },
  },

  // ─── demo copies (M7): written only by the job functions ───
  // Building B is the world's demo copy; its member reads the row (expiry,
  // personas), nobody writes it through the table.
  demo_copies: {
    statements: {
      select: (w) => s("select id from demo_copies where id = $1", w.demoCopy),
      insert: (w, actor) =>
        s(
          `insert into demo_copies (building_id, personas, expires_at)
           values ($1, $2, now() + interval '1 day')`,
          w.buildingA,
          JSON.stringify([{ key: "jana", userId: actor }]),
        ),
      update: (w) =>
        s("update demo_copies set expires_at = expires_at where id = $1", w.demoCopy),
      delete: (w) => s("delete from demo_copies where id = $1", w.demoCopy),
    },
    allow: { select: ["otherBoard"] },
  },
};

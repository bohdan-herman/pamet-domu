// A small, fixed world for database tests, inserted as the owner (which
// bypasses RLS). Building A has a board member, two owners (units 12 and 7)
// and a revoked owner; building B has its own board member; one user belongs
// nowhere. Every id is fresh, so test files never collide.
import { randomBytes, randomUUID } from "node:crypto";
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
    await c.query(
      `insert into auth_jwks (id, public_key, private_key, created_at) values ($1, '{}', 'encrypted', now())`,
      [o.jwk],
    );
    await c.query("commit");
  });
  return w;
}

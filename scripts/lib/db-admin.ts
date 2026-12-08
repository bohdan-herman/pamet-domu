// Owner-only database administration (ADR 0005): never run by the Worker.
import type { ClientBase } from "pg";

export const LOCAL_OWNER_URL = "postgresql://postgres:postgres@127.0.0.1:55432/pamet_domu";

/** Letters, digits, - and _ only: ALTER ROLE takes no bind parameters. */
const ROLE_PASSWORD = /^[A-Za-z0-9_-]{12,128}$/;
const CONTEXT_KEY = /^[0-9a-f]{64}$/;

export const RUNTIME_ROLES = ["app_user", "auth_svc"] as const;
export type RuntimeRole = (typeof RUNTIME_ROLES)[number];

/** Gives the NOLOGIN roles from the foundation migration a login password. */
export async function bootstrapRoles(
  client: ClientBase,
  passwords: Record<RuntimeRole, string>,
): Promise<void> {
  for (const role of RUNTIME_ROLES) {
    const password = passwords[role];
    if (!ROLE_PASSWORD.test(password)) {
      throw new Error(`The password for ${role} must match ${ROLE_PASSWORD.source}`);
    }
    await client.query(`alter role ${role} with login password '${password}'`);
  }
}

/**
 * Stores the context HMAC key (ADR 0004). A different current key moves to
 * `context_hmac_key_previous`, so contexts signed by the old Worker version
 * stay valid until it is replaced (rotation).
 */
export async function setContextKey(client: ClientBase, key: string): Promise<void> {
  if (!CONTEXT_KEY.test(key))
    throw new Error("The context key must be 64 lowercase hex characters");
  await client.query("begin");
  try {
    await client.query(
      `insert into app_private.settings (key, value)
       select 'context_hmac_key_previous', value from app_private.settings
        where key = 'context_hmac_key' and value <> $1
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [key],
    );
    await client.query(
      `insert into app_private.settings (key, value) values ('context_hmac_key', $1)
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [key],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

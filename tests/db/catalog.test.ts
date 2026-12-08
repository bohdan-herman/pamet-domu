// Least privilege of the runtime roles (ADR 0004 layer 2; the M1 T2 suite
// extends this to every table).
import type pg from "pg";
import { describe, expect, it } from "vitest";
import { testDb, withClient } from "../support/db";

describe("runtime roles", () => {
  it("cannot bypass RLS and are not superusers", async () => {
    const { rows } = await withClient(testDb().ownerUrl, (c) =>
      c.query(
        `select rolname, rolbypassrls, rolsuper, rolcreaterole, rolcreatedb, rolinherit
           from pg_roles where rolname in ('app_user', 'auth_svc') order by rolname`,
      ),
    );
    expect(rows).toEqual([
      { rolname: "app_user", rolbypassrls: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolinherit: false },
      { rolname: "auth_svc", rolbypassrls: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolinherit: false },
    ]);
  });

  it("own nothing in the database", async () => {
    const { rows } = await withClient(testDb().ownerUrl, (c) =>
      c.query(
        `select c.relname from pg_class c join pg_roles r on r.oid = c.relowner
          where r.rolname in ('app_user', 'auth_svc')
         union all
         select p.proname from pg_proc p join pg_roles r on r.oid = p.proowner
          where r.rolname in ('app_user', 'auth_svc')`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it("app_user cannot read the context key", async () => {
    await withClient(testDb().appUrl, async (c) => {
      await expect(c.query("select value from app_private.settings")).rejects.toMatchObject({
        code: "42501",
      });
    });
  });

  it("app_user cannot create objects in public", async () => {
    await withClient(testDb().appUrl, async (c) => {
      await expect(c.query("create table public.intruder (id int)")).rejects.toMatchObject({
        code: "42501",
      });
    });
  });

  it("only app_user may execute the functions in schema app, nobody those in app_private", async () => {
    const { rows } = await withClient(testDb().ownerUrl, (c) =>
      c.query(
        `select n.nspname as schema, p.proname,
                has_function_privilege('app_user', p.oid, 'execute') as app_user,
                has_function_privilege('auth_svc', p.oid, 'execute') as auth_svc,
                exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner)))
                         where grantee = 0 and privilege_type = 'EXECUTE') as public
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname in ('app', 'app_private') order by 1, 2`,
      ),
    );
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(row, `${row.schema}.${row.proname}`).toMatchObject({
        app_user: row.schema === "app",
        auth_svc: false,
        public: false,
      });
    }
  });
});

// ADR 0004 T2: no bypass. Every table is under forced RLS, policies name a
// runtime role (never PUBLIC), security-definer functions pin search_path and
// belong to a role that bypasses RLS, and the two runtime roles stay apart.
describe("catalog (T2)", () => {
  const owner = <T extends pg.QueryResultRow>(sql: string) =>
    withClient(testDb().ownerUrl, (c) => c.query<T>(sql)).then((r) => r.rows);

  it("enables and forces RLS on every table in public", async () => {
    const rows = await owner<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
          and not (c.relrowsecurity and c.relforcerowsecurity)`,
    );
    expect(rows).toEqual([]);
  });

  it("gives every table except Prisma's history at least one policy, none to PUBLIC", async () => {
    const withoutPolicy = await owner<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
        order by 1`,
    );
    expect(withoutPolicy.map((r) => r.relname)).toEqual(["_prisma_migrations"]);
    const publicPolicies = await owner<{ polname: string }>(
      `select polname from pg_policy where 0 = any(polroles)`,
    );
    expect(publicPolicies).toEqual([]);
  });

  it("grants nothing on tables to PUBLIC", async () => {
    const rows = await owner<{ table_name: string }>(
      `select table_name from information_schema.role_table_grants
        where table_schema in ('public', 'app_private') and grantee = 'PUBLIC'`,
    );
    expect(rows).toEqual([]);
  });

  it("keeps app_user away from auth_* and auth_svc inside auth_*", async () => {
    const rows = await owner<{ grantee: string; table_name: string }>(
      `select distinct grantee, table_name from information_schema.role_table_grants
        where table_schema = 'public' and grantee in ('app_user', 'auth_svc')
          and (grantee = 'app_user') = (table_name like 'auth\\_%')`,
    );
    expect(rows).toEqual([]);
  });

  it("pins search_path on security-definer functions owned by an RLS-bypassing role", async () => {
    const rows = await owner<{ proname: string; config: string[] | null; bypass: boolean }>(
      `select p.proname, p.proconfig as config, (r.rolsuper or r.rolbypassrls) as bypass
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         join pg_roles r on r.oid = p.proowner
        where n.nspname in ('app', 'app_private') and p.prosecdef`,
    );
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(row.config, row.proname).toEqual(['search_path=""']);
      expect(row.bypass, row.proname).toBe(true);
    }
  });
});

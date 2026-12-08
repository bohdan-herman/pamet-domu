// Least privilege of the runtime roles (ADR 0004 layer 2; the M1 T2 suite
// extends this to every table).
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

  it("only app_user may execute the context functions", async () => {
    const { rows } = await withClient(testDb().ownerUrl, (c) =>
      c.query(
        `select p.proname,
                has_function_privilege('app_user', p.oid, 'execute') as app_user,
                has_function_privilege('auth_svc', p.oid, 'execute') as auth_svc,
                p.prosecdef as security_definer,
                p.proconfig as config
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'app' order by p.proname`,
      ),
    );
    expect(rows.map((r) => r.proname)).toEqual([
      "current_actor_kind",
      "current_context",
      "current_user_id",
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ app_user: true, auth_svc: false, security_definer: true });
      expect(row.config).toEqual(['search_path=""']);
    }
  });
});

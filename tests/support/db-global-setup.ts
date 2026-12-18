// Global setup of the `db` Vitest project: migrate a dedicated test database,
// give the runtime roles their local passwords, store a fresh context key and
// reset the shared AI counters.
// Env (CI): TEST_DATABASE_URL_OWNER. Default: the Docker database from
// docker-compose.yml (`pnpm db:up`).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { bootstrapRoles, setContextKey } from "../../scripts/lib/db-admin.ts";

export const LOCAL_TEST_OWNER_URL =
  "postgresql://postgres:postgres@127.0.0.1:55432/pamet_domu_test";
export const ROLE_PASSWORDS = { app_user: "app_user_local", auth_svc: "auth_svc_local" };

export interface TestDatabase {
  ownerUrl: string;
  appUrl: string;
  authUrl: string;
  contextKey: string;
}

declare module "vitest" {
  export interface ProvidedContext {
    db: TestDatabase;
  }
}

function roleUrl(ownerUrl: string, role: keyof typeof ROLE_PASSWORDS): string {
  const url = new URL(ownerUrl);
  url.username = role;
  url.password = ROLE_PASSWORDS[role];
  return url.toString();
}

export default async function setup(project: TestProject): Promise<void> {
  const ownerUrl = process.env.TEST_DATABASE_URL_OWNER ?? LOCAL_TEST_OWNER_URL;
  execFileSync("node_modules/.bin/prisma", ["migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL_OWNER: ownerUrl },
    stdio: "ignore",
  });

  const contextKey = randomBytes(32).toString("hex");
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await bootstrapRoles(client, ROLE_PASSWORDS);
    await client.query("delete from app_private.settings");
    // Shared AI counters (global month, demo and open pools) outlive a run in
    // this database; their limit is fixed by the month's first reservation
    // and the release job now charges what earlier runs left reserved. Each
    // run starts them afresh.
    await client.query(
      "update ai_calls set status = 'released', settled_at = now() where status = 'reserved'",
    );
    await client.query("delete from budget_counters where building_id is null and user_id is null");
    await setContextKey(client, contextKey);
  } finally {
    await client.end();
  }

  project.provide("db", {
    ownerUrl,
    appUrl: roleUrl(ownerUrl, "app_user"),
    authUrl: roleUrl(ownerUrl, "auth_svc"),
    contextKey,
  });
}

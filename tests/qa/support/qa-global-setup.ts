// Global setup of the `qa` Vitest project (docs/qa/crud-and-filters.md):
// the same migrate → role passwords → context key as the `db` project, but
// on its own database, so the QA matrix never shares rows or the context
// key with `pnpm test:db` (pamet_domu_test) or the dev database.
// Env: QA_DATABASE_URL_OWNER (a database that is neither of those two).
import pg from "pg";
import type { TestProject } from "vitest/node";
import setupTestDatabase from "../../support/db-global-setup";

const LOCAL_QA_OWNER_URL = "postgresql://postgres:postgres@127.0.0.1:55432/pamet_domu_qa";
const SHARED_DATABASES = new Set(["pamet_domu", "pamet_domu_test"]);

export default async function setup(project: TestProject): Promise<void> {
  const ownerUrl = process.env.QA_DATABASE_URL_OWNER ?? LOCAL_QA_OWNER_URL;
  const url = new URL(ownerUrl);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name) || SHARED_DATABASES.has(name)) {
    throw new Error(`The QA suite needs its own database, not "${name}"`);
  }

  // CREATE DATABASE takes no bind parameters; the name is checked above.
  const admin = new URL(ownerUrl);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
    if (rowCount === 0) await client.query(`create database ${name}`);
  } finally {
    await client.end();
  }

  process.env.TEST_DATABASE_URL_OWNER = ownerUrl;
  await setupTestDatabase(project);
}

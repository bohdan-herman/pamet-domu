// pnpm db:bootstrap-roles — owner only, once per environment (ADR 0005).
// Env: DATABASE_URL_OWNER (default: local Docker), APP_USER_PASSWORD, AUTH_SVC_PASSWORD.
import pg from "pg";
import { bootstrapRoles, LOCAL_OWNER_URL } from "./lib/db-admin.ts";

const appUser = process.env.APP_USER_PASSWORD;
const authSvc = process.env.AUTH_SVC_PASSWORD;
if (!appUser || !authSvc) {
  console.error("Set APP_USER_PASSWORD and AUTH_SVC_PASSWORD.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL_OWNER || LOCAL_OWNER_URL,
});
await client.connect();
try {
  await bootstrapRoles(client, { app_user: appUser, auth_svc: authSvc });
  console.log("Roles app_user and auth_svc can log in.");
} finally {
  await client.end();
}

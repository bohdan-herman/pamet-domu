// pnpm db:set-context-key — owner only (ADR 0004/0005).
// Env: DATABASE_URL_OWNER (default: local Docker), DB_CONTEXT_HMAC_KEY (the Worker secret).
import pg from "pg";
import { LOCAL_OWNER_URL, setContextKey } from "./lib/db-admin.ts";

const key = process.env.DB_CONTEXT_HMAC_KEY;
if (!key) {
  console.error("Set DB_CONTEXT_HMAC_KEY.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL_OWNER || LOCAL_OWNER_URL,
});
await client.connect();
try {
  await setContextKey(client, key);
  console.log("Context key stored in app_private.settings.");
} finally {
  await client.end();
}

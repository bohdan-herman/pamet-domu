// Local runs only: every run starts several demo copies, and a start never
// recycles a copy younger than 30 minutes (security review M2), so a few
// runs in a row would fill the local cap and the demo specs would meet
// "demo is full". The copies of earlier runs are expired here (owner SQL on
// the local Docker database); the hourly purge or the next start removes
// them. Never runs against a deployed preview.
import pg from "pg";
import { LOCAL_OWNER_URL } from "../../scripts/lib/db-admin.ts";

export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_BASE_URL) return;
  const db = new pg.Client({ connectionString: LOCAL_OWNER_URL });
  await db.connect();
  try {
    await db.query("update demo_copies set expires_at = now() where expires_at > now()");
  } finally {
    await db.end();
  }
}

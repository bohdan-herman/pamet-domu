import "server-only";
import { withJob } from "@/server/db/rls";

/**
 * True when Postgres answers as app_user and verifies our signed context,
 * i.e. the connection, the role and the context key all work.
 */
export async function databaseIsUp(): Promise<boolean> {
  const rows = await withJob(
    "health",
    (tx) => tx.$queryRaw<{ kind: string | null }[]>`select app.current_actor_kind() as kind`,
  );
  return rows[0]?.kind === "job";
}

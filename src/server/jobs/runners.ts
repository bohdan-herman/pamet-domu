import "server-only";
import { createClaude } from "@/server/ai/client";
import { pruneUnusedClients } from "@/server/auth/oauth-grants";
import { getAuth, getOAuthServerAuth } from "@/server/auth/session";
import { deleteDemoCopy, listExpiredDemoCopies, purgeRetention } from "@/server/dal/demo";
import { findStaleSteps, releaseStaleReservations } from "@/server/dal/ingest";
import { deletePersonaUsers } from "@/server/demo/accounts";
import { purgeDemoCopies } from "@/server/demo/purge";
import { pollExtractionBatches } from "@/server/ingest/batch";
import { claudeConfig, type Env } from "@/server/platform/env";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";
import { buildingPrefix } from "@/server/storage/keys";
import { deletePrefix } from "@/server/storage/r2";
import type { JobRunners } from "./run";

const RECLAIM_BATCH = 25;
/** Batch create, retrieve and results calls of one tick. */
const BATCH_TIMEOUT_MS = 30_000;
/** The AI ledger and spend counters are kept for 180 days (architecture § 9.3). */
export const RETENTION_DAYS = 180;

/** The jobs of the cron tick and the admin route, bound to this request's env. */
export function jobRunners(env: Env, log: Logger): JobRunners {
  const enqueue = async (message: IngestMessage) => {
    await env.INGEST_QUEUE.send(message);
  };
  return {
    release_reservations: releaseStaleReservations,

    // M4.8: only while the batch path is on and Claude is configured.
    poll_batches: async () => {
      const claude = env.AI_EXTRACT_BATCH === "on" ? claudeConfig(env) : null;
      if (!claude) return 0;
      const result = await pollExtractionBatches({
        claude: createClaude(claude, BATCH_TIMEOUT_MS),
        model: env.AI_MODEL_EXTRACT,
        recheck: true,
        enqueue,
        log,
      });
      return result.finished;
    },

    // A lost message or a dead consumer: re-send the step (M2.3).
    reclaim_steps: async () => {
      const stale = await findStaleSteps(RECLAIM_BATCH);
      for (const step of stale) {
        await enqueue({
          v: 1,
          kind: "ingest",
          requestId: crypto.randomUUID(),
          runId: crypto.randomUUID(),
          ...step,
        });
      }
      return stale.length;
    },

    // Expired demo copies with their persona users and own uploads (M7.3).
    purge_demo: async () => {
      const auth = getAuth();
      const result = await purgeDemoCopies({
        listExpired: listExpiredDemoCopies,
        deleteUsers: (userIds) => deletePersonaUsers(auth, userIds),
        deleteFiles: (buildingId) => deletePrefix(env.DOCS_BUCKET, buildingPrefix(buildingId)),
        deleteCopy: deleteDemoCopy,
        log,
      });
      if (result.failed > 0) throw new Error(`${result.failed} demo copies not purged`);
      return result.purged;
    },

    // Abandoned OAuth clients, while the MCP OAuth server is on (ADR 0010).
    prune_oauth_clients: async () => {
      const oauth = getOAuthServerAuth();
      return oauth ? pruneUnusedClients(oauth) : 0;
    },

    purge_retention: async () => {
      const { aiCalls, budgetCounters } = await purgeRetention(RETENTION_DAYS);
      return aiCalls + budgetCounters;
    },
  };
}

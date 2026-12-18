import "server-only";
import type { ExpiredCopy } from "@/server/dal/demo";
import type { Logger } from "@/server/platform/logger";

export interface PurgeDeps {
  listExpired(limit: number): Promise<ExpiredCopy[]>;
  deleteUsers(userIds: string[]): Promise<void>;
  /** Deletes the copy's own uploads (its R2 prefix); never the template's objects. */
  deleteFiles(buildingId: string): Promise<number>;
  deleteCopy(buildingId: string): Promise<boolean>;
  log: Logger;
}

/** Copies per run: one tick stays short; the next tick takes the rest. */
export const PURGE_BATCH = 20;

/**
 * Deletes expired demo copies (24 h, or recycled at the cap; ADR 0011,
 * AC13, AC14). Order matters for retries: persona users first, then the
 * copy's files, the building last, because the building's demo_copies row
 * is what lists the users and the files. A copy that fails is logged and
 * left for the next run; the others go on.
 */
export async function purgeDemoCopies(
  deps: PurgeDeps,
  limit = PURGE_BATCH,
): Promise<{ purged: number; failed: number }> {
  const expired = await deps.listExpired(limit);
  let purged = 0;
  let failed = 0;
  for (const copy of expired) {
    try {
      await deps.deleteUsers(copy.userIds);
      const files = await deps.deleteFiles(copy.buildingId);
      if (await deps.deleteCopy(copy.buildingId)) purged += 1;
      deps.log.info("demo.purged", { buildingId: copy.buildingId, files });
    } catch (error) {
      failed += 1;
      deps.log.error("demo.purge_failed", { buildingId: copy.buildingId, error });
    }
  }
  return { purged, failed };
}

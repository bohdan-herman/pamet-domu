import "server-only";
import { dbErrorInfo } from "@/server/db/errors";
import { withUser, type Viewer } from "@/server/db/rls";
import type { IngestPurpose, TokenUsage } from "@/server/ai/models";

/**
 * The ledger key of an interactive call: namespaced by user, so a client's
 * key can never name someone else's reservation (security review H1). The
 * database refuses any key it has seen before on this path.
 */
export const reservationKey = (purpose: "chat" | "draft", userId: string, key: string) =>
  `${purpose}:${userId}:${key}`;

export interface Reservation {
  buildingId: string;
  purpose: IngestPurpose;
  model: string;
  promptVersion: string;
  estimateMicroUsd: number;
  idempotencyKey: string;
  buildingMonthLimitMicroUsd: number;
  globalMonthLimitMicroUsd: number;
}

export type ReserveResult = { ok: true; callId: string } | { ok: false; code: "over_budget" };

/**
 * Reserves an estimate against the building's month and the global month
 * in one statement (app.reserve_ai_budget, ADR 0008). Ingestion is charged
 * to the building, never to the uploader's daily allowance.
 */
export async function reserveAiCall(viewer: Viewer, r: Reservation): Promise<ReserveResult> {
  try {
    const rows = await withUser(
      viewer,
      (tx) => tx.$queryRaw<{ id: string }[]>`
        select app.reserve_ai_budget(${r.buildingId}::uuid, ${r.purpose}::public.ai_purpose,
          ${r.model}, ${r.promptVersion}, ${r.estimateMicroUsd}::bigint, ${r.idempotencyKey},
          null::bigint, ${r.buildingMonthLimitMicroUsd}::bigint,
          ${r.globalMonthLimitMicroUsd}::bigint)::text as id`,
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("reserve_ai_budget returned no id");
    return { ok: true, callId: id };
  } catch (error) {
    if (dbErrorInfo(error).hint === "over_budget") return { ok: false, code: "over_budget" };
    throw error;
  }
}

export interface Settlement extends TokenUsage {
  costMicroUsd: number;
  latencyMs: number;
  stopReason: string | null;
  refusalCategory: string | null;
}

/** Settles a reservation with the real usage; a second call is a no-op. */
export async function settleAiCall(viewer: Viewer, callId: string, s: Settlement): Promise<void> {
  await withUser(
    viewer,
    (tx) => tx.$executeRaw`
      select app.settle_ai_call(${callId}::uuid, ${s.costMicroUsd}::bigint, ${s.inputTokens}::int,
        ${s.outputTokens}::int, ${s.cacheReadTokens}::int, ${s.cacheWriteTokens}::int,
        ${s.latencyMs}::int, ${s.stopReason}, ${s.refusalCategory}, false)`,
  );
}

/** Releases a reservation whose call failed before any usage (cost 0). */
export async function releaseAiCall(viewer: Viewer, callId: string): Promise<void> {
  await withUser(
    viewer,
    (tx) => tx.$executeRaw`
      select app.settle_ai_call(${callId}::uuid, 0::bigint, 0, 0, 0, 0, null::int,
        'error', null, true)`,
  );
}

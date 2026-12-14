// One eval question through the real chat (retrieval under RLS, the budget
// ledger, citations, storage), and the answer as the grader needs it.
import { randomUUID } from "node:crypto";
import { CHAT_SETTINGS } from "@/server/ai/models";
import type { MemberViewer } from "@/server/auth/guards";
import type { ChatModel } from "@/server/chat/model";
import { runChat } from "@/server/chat/stream";
import { getConversation } from "@/server/dal/conversations";
import { createLogger } from "@/server/platform/logger";
import type { Embedder } from "@/server/retrieval/embed";
import type { AskEvent } from "@/lib/ask";
import { ownerQuery } from "../../support/db";
import type { GradedAnswer } from "./metrics";

export interface AskedTurn extends GradedAnswer {
  conversationId: string | null;
  events: AskEvent[];
  error: string | null;
}

export async function askOnce(
  deps: { embed: Embedder; model: ChatModel; modelName: string; minSimilarity: number },
  viewer: MemberViewer,
  keyOf: Map<string, string>,
  question: string,
  lang: "cs" | "en",
  conversationId: string | null = null,
): Promise<AskedTurn> {
  const events: AskEvent[] = [];
  for await (const event of runChat(
    {
      ...deps,
      // The eval's own ceiling is EVAL_BUDGET_USD (see spentMicroUsd).
      limits: {
        userDayMicroUsd: 100_000_000,
        buildingMonthMicroUsd: 100_000_000,
        globalMonthMicroUsd: 1_000_000_000,
      },
      requestId: `eval_${randomUUID().slice(0, 8)}`,
      log: createLogger({}, () => undefined),
    },
    viewer,
    { conversationId, question, idempotencyKey: randomUUID(), locale: lang },
    new AbortController().signal,
  )) {
    events.push(event);
  }
  const meta = events.find((e) => e.type === "meta");
  const id = meta?.type === "meta" ? meta.conversationId : conversationId;
  const answer = id ? (await getConversation(viewer, id))?.turns.at(-1)?.answer : null;
  const error = events.find((e) => e.type === "error");
  return {
    conversationId: id,
    events,
    error: error?.type === "error" ? error.code : null,
    status: answer?.status ?? "failed",
    content: answer?.content ?? "",
    citedDocuments: (answer?.citations ?? []).map((c) => keyOf.get(c.documentId) ?? "?"),
  };
}

/** What the eval's chat calls cost so far in this building (the ledger). */
export async function spentMicroUsd(buildingId: string): Promise<number> {
  const [row] = await ownerQuery<{ spent: string }>(
    `select coalesce(sum(coalesce(cost_micro_usd, reserved_micro_usd)), 0)::text as spent
       from ai_calls where building_id = $1 and purpose = 'chat' and status <> 'released'`,
    [buildingId],
  );
  return Number(row?.spent ?? 0);
}

/** Stop before a call that could cross the budget. */
export const withinBudget = (spent: number, budgetUsd: number): boolean =>
  spent + CHAT_SETTINGS.estimateMicroUsd <= budgetUsd * 1_000_000;

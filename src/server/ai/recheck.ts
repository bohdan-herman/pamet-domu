import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { FieldKey } from "@/lib/extraction";
import { releaseAiCall, reserveAiCall, settleAiCall } from "@/server/dal/ai-calls";
import { FALLBACK_BETA, isTransientClaudeError } from "./client";
import type { AiContext } from "./extract";
import { callCostMicroUsd, PURPOSE_SETTINGS } from "./models";
import {
  parseVerdict,
  RECHECK_PROMPT_VERSION,
  RECHECK_SYSTEM,
  recheckQuestion,
  type RecheckVerdict,
} from "./prompts/recheck.v1";

/** One citable block of the document: a paragraph of one page, with its offsets. */
export interface SourceBlock {
  page: number;
  start: number;
  end: number;
  text: string;
}

/** A paragraph longer than this is split at line breaks, so citations stay precise. */
const MAX_BLOCK_CHARS = 800;

/**
 * The document as custom content (ADR 0008 step 5): one text block per
 * paragraph of each page, so a `content_block_location` citation maps back
 * to a page and a character range. Pure.
 */
export function sourceBlocks(pages: { pageNo: number; text: string }[]): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  for (const page of pages) {
    const lines = [...page.text.matchAll(/[^\n]+/g)].map((m) => ({ start: m.index, text: m[0] }));
    let current: SourceBlock | null = null;
    let previousEnd = 0;
    for (const line of lines) {
      // A blank line between two lines ends a paragraph.
      const gap = page.text.slice(previousEnd, line.start);
      const joins =
        current !== null &&
        line.text.trim() !== "" &&
        !/\n\s*\n/.test(gap) &&
        current.text.length + line.text.length + 1 <= MAX_BLOCK_CHARS;
      if (current !== null && joins) {
        current = {
          page: current.page,
          start: current.start,
          end: line.start + line.text.length,
          text: `${current.text}\n${line.text}`,
        };
      } else {
        if (current !== null) blocks.push(current);
        current = line.text.trim()
          ? {
              page: page.pageNo,
              start: line.start,
              end: line.start + line.text.length,
              text: line.text,
            }
          : null;
      }
      previousEnd = line.start + line.text.length;
    }
    if (current !== null) blocks.push(current);
  }
  return blocks;
}

export type RecheckResult =
  | { ok: true; verdict: RecheckVerdict; evidence: SourceBlock | null; aiCallId: string }
  | { ok: false; reason: "over_budget" | "transient" | "failed" };

/**
 * Pass 2 for one unverified field: citations on, no structured output
 * (CLAUDE.md rule 8). The document block carries `cache_control`, so every
 * field of the same document after the first reads it from the cache. The
 * cited range must be blocks of this document; anything else is ignored.
 */
export async function recheckField(
  ctx: AiContext,
  request: {
    model: string;
    idempotencyKey: string;
    blocks: SourceBlock[];
    fieldKey: FieldKey;
    entityKey: string;
    value: unknown;
  },
): Promise<RecheckResult> {
  const settings = PURPOSE_SETTINGS.recheck;
  const reservation = await reserveAiCall(ctx.viewer, {
    buildingId: ctx.buildingId,
    purpose: "recheck",
    model: request.model,
    promptVersion: RECHECK_PROMPT_VERSION,
    estimateMicroUsd: settings.estimateMicroUsd,
    idempotencyKey: request.idempotencyKey,
    buildingMonthLimitMicroUsd: ctx.limits.buildingMonthMicroUsd,
    globalMonthLimitMicroUsd: ctx.limits.globalMonthMicroUsd,
  });
  if (!reservation.ok) return { ok: false, reason: "over_budget" };

  const started = Date.now();
  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await ctx.claude.beta.messages.create({
      model: request.model,
      max_tokens: settings.maxTokens,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      output_config: { effort: settings.effort },
      system: [{ type: "text", text: RECHECK_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: {
                type: "content",
                content: request.blocks.map((block) => ({ type: "text", text: block.text })),
              },
              title: "Dokument",
              citations: { enabled: true },
              cache_control: { type: "ephemeral" },
            },
            {
              type: "text",
              text: recheckQuestion(request.fieldKey, request.entityKey, request.value),
            },
          ],
        },
      ],
    });
  } catch (error) {
    await releaseAiCall(ctx.viewer, reservation.callId);
    const transient = isTransientClaudeError(error);
    ctx.log.warn("ai.call.error", {
      purpose: "recheck",
      transient,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, reason: transient ? "transient" : "failed" };
  }

  const { usage, costMicroUsd } = callCostMicroUsd(response.model, response.usage);
  const refusalCategory =
    response.stop_reason === "refusal" ? (response.stop_details?.category ?? "unspecified") : null;
  await settleAiCall(ctx.viewer, reservation.callId, {
    ...usage,
    costMicroUsd,
    latencyMs: Date.now() - started,
    stopReason: response.stop_reason,
    refusalCategory,
  });
  ctx.log.info("ai.call", {
    purpose: "recheck",
    model: response.model,
    promptVersion: RECHECK_PROMPT_VERSION,
    stopReason: response.stop_reason,
    refusalCategory,
    costMicroUsd,
    ...usage,
  });
  return { ok: true, ...readRecheck(response, request.blocks), aiCallId: reservation.callId };
}

interface RecheckResponseLike {
  stop_reason: string | null;
  content: ReadonlyArray<
    | {
        type: "text";
        text: string;
        citations?: ReadonlyArray<{
          type: string;
          start_block_index?: number;
          end_block_index?: number;
        }> | null;
      }
    | { type: string }
  >;
}

/**
 * The verdict and the first cited block range. A refusal or a truncated
 * answer counts as not found; so does CONFIRMED without a citation.
 */
export function readRecheck(
  response: RecheckResponseLike,
  blocks: SourceBlock[],
): { verdict: RecheckVerdict; evidence: SourceBlock | null } {
  if (response.stop_reason !== "end_turn") return { verdict: "not_found", evidence: null };
  const texts = response.content.flatMap((block) =>
    block.type === "text" && "text" in block ? [block] : [],
  );
  const verdict = parseVerdict(texts.map((block) => block.text).join(""));
  for (const block of texts) {
    for (const citation of block.citations ?? []) {
      if (citation.type !== "content_block_location") continue;
      const from = citation.start_block_index ?? -1;
      const to = (citation.end_block_index ?? 0) - 1;
      const first = blocks[from];
      const last = blocks[to];
      if (!first || !last || to < from) continue;
      // A range that crosses pages is highlighted on its first page.
      const end = last.page === first.page ? last.end : first.end;
      const text = blocks
        .slice(from, to + 1)
        .map((b) => b.text)
        .join("\n");
      return { verdict, evidence: { page: first.page, start: first.start, end, text } };
    }
  }
  return { verdict: verdict === "confirmed" ? "not_found" : verdict, evidence: null };
}

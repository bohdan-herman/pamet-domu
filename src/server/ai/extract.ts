import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Family } from "@/lib/extraction";
import { releaseAiCall, reserveAiCall, settleAiCall } from "@/server/dal/ai-calls";
import type { Viewer } from "@/server/db/rls";
import type { Logger } from "@/server/platform/logger";
import { FALLBACK_BETA, isTransientClaudeError } from "./client";
import { callCostMicroUsd, PURPOSE_SETTINGS } from "./models";
import { EXTRACT_PROMPT_VERSION, extractSystem, extractUserTurn } from "./prompts/extract.v1";
import { FAMILY_SCHEMAS, parseFamilyOutput, type FamilyOutput } from "./schemas/extraction";
import type { BudgetLimits } from "./structured";

/** One pass-1 request may take longer than a classification (up to 8 K tokens out). */
export const EXTRACT_TIMEOUT_MS = 120_000;

export interface AiContext {
  claude: Anthropic;
  viewer: Viewer;
  buildingId: string;
  limits: BudgetLimits;
  log: Logger;
}

export type ExtractFailure =
  "over_budget" | "refusal" | "truncated" | "invalid_output" | "transient" | "failed";

export type Pass1Result =
  | { ok: true; output: FamilyOutput; aiCallId: string | null }
  | { ok: false; reason: ExtractFailure };

interface Pages {
  family: Family;
  pages: { pageNo: number; text: string }[];
}

/** The request body shared by the direct call and the Message Batches path. */
export function extractParams(
  model: string,
  input: Pages,
): Anthropic.MessageCreateParamsNonStreaming {
  const settings = PURPOSE_SETTINGS.extract;
  return {
    model,
    max_tokens: settings.maxTokens,
    system: [
      { type: "text", text: extractSystem(input.family), cache_control: { type: "ephemeral" } },
    ],
    messages: [{ role: "user", content: extractUserTurn(input.pages) }],
    output_config: {
      effort: settings.effort,
      format: zodOutputFormat(FAMILY_SCHEMAS[input.family]),
    },
  };
}

interface ResponseLike {
  stop_reason: string | null;
  content: ReadonlyArray<{ type: string; text?: string }>;
}

/**
 * Reads a pass-1 response: `stop_reason` first, then the JSON, then the
 * family schema (model output is untrusted, LLM05).
 */
export function readExtractResponse(
  family: Family,
  response: ResponseLike,
): { ok: true; output: FamilyOutput } | { ok: false; reason: ExtractFailure } {
  if (response.stop_reason === "refusal") return { ok: false, reason: "refusal" };
  if (response.stop_reason === "max_tokens") return { ok: false, reason: "truncated" };
  const text = response.content.find((block) => block.type === "text")?.text;
  if (text === undefined) return { ok: false, reason: "invalid_output" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid_output" };
  }
  const output = parseFamilyOutput(family, json);
  return output ? { ok: true, output } : { ok: false, reason: "invalid_output" };
}

/**
 * Pass 1 as one direct request (ADR 0008): reserve → call with the
 * server-side refusal fallback → settle every attempt's usage → read.
 * Logs ids, tokens and cost only, never the document or the output.
 */
export async function extractDirect(
  ctx: AiContext,
  request: Pages & { model: string; idempotencyKey: string },
): Promise<Pass1Result> {
  const settings = PURPOSE_SETTINGS.extract;
  const reservation = await reserveAiCall(ctx.viewer, {
    buildingId: ctx.buildingId,
    purpose: "extract",
    model: request.model,
    promptVersion: EXTRACT_PROMPT_VERSION,
    estimateMicroUsd: settings.estimateMicroUsd,
    idempotencyKey: request.idempotencyKey,
    buildingMonthLimitMicroUsd: ctx.limits.buildingMonthMicroUsd,
    globalMonthLimitMicroUsd: ctx.limits.globalMonthMicroUsd,
  });
  if (!reservation.ok) {
    ctx.log.warn("ai.over_budget", { purpose: "extract" });
    return { ok: false, reason: "over_budget" };
  }

  const started = Date.now();
  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await ctx.claude.beta.messages.create(
      { ...extractParams(request.model, request), betas: [FALLBACK_BETA], fallbacks: "default" },
      { timeout: EXTRACT_TIMEOUT_MS },
    );
  } catch (error) {
    await releaseAiCall(ctx.viewer, reservation.callId);
    const transient = isTransientClaudeError(error);
    ctx.log.warn("ai.call.error", {
      purpose: "extract",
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
    purpose: "extract",
    model: response.model,
    promptVersion: EXTRACT_PROMPT_VERSION,
    stopReason: response.stop_reason,
    refusalCategory,
    costMicroUsd,
    ...usage,
  });
  const read = readExtractResponse(request.family, response);
  return read.ok ? { ...read, aiCallId: reservation.callId } : read;
}

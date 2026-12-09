import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { releaseAiCall, reserveAiCall, settleAiCall } from "@/server/dal/ai-calls";
import type { Viewer } from "@/server/db/rls";
import type { Logger } from "@/server/platform/logger";
import { isTransientClaudeError } from "./client";
import { costMicroUsd, PURPOSE_SETTINGS, type IngestPurpose } from "./models";

export interface StructuredRequest<T> {
  purpose: IngestPurpose;
  model: string;
  promptVersion: string;
  /** Same key → same reservation (a redelivered step reserves once). */
  idempotencyKey: string;
  system: string;
  content: Anthropic.MessageParam["content"];
  schema: z.ZodType<T>;
}

export interface BudgetLimits {
  buildingMonthMicroUsd: number;
  globalMonthMicroUsd: number;
}

export type StructuredResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: "over_budget" | "refusal" | "truncated" | "invalid_output" | "transient" | "failed";
    };

/**
 * One structured-output request (ADR 0008): reserve the estimate, call,
 * settle the real usage, then check `stop_reason` before reading anything.
 * The output is validated with the same zod schema it was requested with.
 * Logs ids, tokens and cost only — never the prompt or the output.
 */
export async function callStructured<T>(
  claude: Anthropic,
  viewer: Viewer,
  buildingId: string,
  limits: BudgetLimits,
  request: StructuredRequest<T>,
  log: Logger,
): Promise<StructuredResult<T>> {
  const settings = PURPOSE_SETTINGS[request.purpose];
  const reservation = await reserveAiCall(viewer, {
    buildingId,
    purpose: request.purpose,
    model: request.model,
    promptVersion: request.promptVersion,
    estimateMicroUsd: settings.estimateMicroUsd,
    idempotencyKey: request.idempotencyKey,
    buildingMonthLimitMicroUsd: limits.buildingMonthMicroUsd,
    globalMonthLimitMicroUsd: limits.globalMonthMicroUsd,
  });
  if (!reservation.ok) {
    log.warn("ai.over_budget", { purpose: request.purpose });
    return { ok: false, reason: "over_budget" };
  }

  const started = Date.now();
  let response: Anthropic.Message;
  try {
    response = await claude.messages.create({
      model: request.model,
      max_tokens: settings.maxTokens,
      system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: request.content }],
      output_config: { effort: settings.effort, format: zodOutputFormat(request.schema) },
    });
  } catch (error) {
    await releaseAiCall(viewer, reservation.callId);
    const transient = isTransientClaudeError(error);
    log.warn("ai.call.error", {
      purpose: request.purpose,
      transient,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, reason: transient ? "transient" : "failed" };
  }

  const usage = {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
  };
  const cost = costMicroUsd(response.model, usage);
  const refusalCategory =
    response.stop_reason === "refusal" ? (response.stop_details?.category ?? "unspecified") : null;
  await settleAiCall(viewer, reservation.callId, {
    ...usage,
    costMicroUsd: cost,
    latencyMs: Date.now() - started,
    stopReason: response.stop_reason,
    refusalCategory,
  });
  log.info("ai.call", {
    purpose: request.purpose,
    model: response.model,
    promptVersion: request.promptVersion,
    stopReason: response.stop_reason,
    refusalCategory,
    costMicroUsd: cost,
    ...usage,
  });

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
  const parsed = request.schema.safeParse(json);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, reason: "invalid_output" };
}

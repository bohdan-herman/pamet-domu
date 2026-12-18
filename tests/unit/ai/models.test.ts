import { describe, expect, it } from "vitest";
import { callCostMicroUsd, costMicroUsd, usdToMicro } from "@/server/ai/models";

const usage = { inputTokens: 1_000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 };

describe("costMicroUsd (ADR 0008)", () => {
  it("prices input and output per model", () => {
    expect(costMicroUsd("claude-haiku-5-5", usage)).toBe(200); // 100 + 100
    expect(costMicroUsd("claude-opus-5-5", usage)).toBe(8_000); // 4000 + 4000
  });

  it("prices cache reads and 5-minute cache writes", () => {
    const cached = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 10_000,
      cacheWriteTokens: 1_000,
    };
    expect(costMicroUsd("claude-sonnet-5-5", cached)).toBe(1_000 + 2_500);
  });

  it("prices an unknown model as the most expensive one and rounds up", () => {
    expect(costMicroUsd("claude-new-model", usage)).toBe(8_000);
    expect(costMicroUsd("claude-haiku-5-5", { ...usage, inputTokens: 1, outputTokens: 0 })).toBe(1);
  });

  it("converts dollars to micro-dollars", () => {
    expect(usdToMicro(2)).toBe(2_000_000);
    expect(usdToMicro(0.25)).toBe(250_000);
  });
});

describe("callCostMicroUsd: a call that fell back to another model", () => {
  const api = { input_tokens: 1_000, output_tokens: 200 };

  it("prices the top-level usage when there is a single attempt", () => {
    expect(callCostMicroUsd("claude-opus-5-5", { ...api, iterations: null })).toEqual({
      usage: { inputTokens: 1_000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costMicroUsd: 8_000,
    });
  });

  it("adds every attempt at its own model's price, the declined one included", () => {
    const result = callCostMicroUsd("claude-opus-5-5", {
      ...api,
      iterations: [
        { input_tokens: 1_000, output_tokens: 100 }, // the declined Opus attempt
        { ...api, model: "claude-sonnet-5-5" }, // the fallback that answered
      ],
    });
    expect(result.costMicroUsd).toBe(4_000 + 2_000 + (2_000 + 2_000));
    expect(result.usage.inputTokens).toBe(2_000);
    expect(result.usage.outputTokens).toBe(300);
  });
});

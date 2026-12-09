import { describe, expect, it } from "vitest";
import { costMicroUsd, usdToMicro } from "@/server/ai/models";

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

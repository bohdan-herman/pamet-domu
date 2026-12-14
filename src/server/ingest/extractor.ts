import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { Family, FieldKey } from "@/lib/extraction";
import { extractDirect, type Pass1Result } from "@/server/ai/extract";
import { goldForFile } from "@/server/ai/gold-labels";
import { recheckField, type RecheckResult, type SourceBlock } from "@/server/ai/recheck";
import type { BudgetLimits } from "@/server/ai/structured";
import type { Viewer } from "@/server/db/rls";
import type { Logger } from "@/server/platform/logger";

/**
 * Who extracts (M4): Claude (pass 1 structured, pass 2 citations), the seed
 * corpus's gold labels when Claude is off, or a scripted extractor in tests.
 * The pipeline never knows which; it verifies every result the same way.
 */
export interface StepAi {
  viewer: Viewer;
  buildingId: string;
  limits: BudgetLimits;
  log: Logger;
}

export interface Pass1Request {
  family: Family;
  pages: { pageNo: number; text: string }[];
  fileSha256: string;
  idempotencyKey: string;
}

export type Pass1Outcome = Pass1Result | { ok: false; reason: "not_extracted" };

export interface RecheckRequest {
  idempotencyKey: string;
  blocks: SourceBlock[];
  fieldKey: FieldKey;
  entityKey: string;
  value: unknown;
}

export interface Extractor {
  kind: "claude" | "gold" | "scripted";
  pass1(ai: StepAi, request: Pass1Request): Promise<Pass1Outcome>;
  /** Null: no second pass; unverified fields go to the board as they are. */
  recheck: ((ai: StepAi, request: RecheckRequest) => Promise<RecheckResult>) | null;
}

export function claudeExtractor(
  claude: Anthropic,
  models: { extract: string; recheck: string },
): Extractor {
  return {
    kind: "claude",
    pass1: (ai, request) => extractDirect({ claude, ...ai }, { ...request, model: models.extract }),
    recheck: (ai, request) =>
      recheckField({ claude, ...ai }, { ...request, model: models.recheck }),
  };
}

/** CLAUDE_MODE=off: the gold labels of a seed file, nothing for any other file. */
export const goldExtractor: Extractor = {
  kind: "gold",
  pass1: async (_ai, request) => {
    const gold = goldForFile(request.fileSha256);
    if (!gold || gold.output.family !== request.family)
      return { ok: false, reason: "not_extracted" };
    return { ok: true, output: gold.output, aiCallId: null };
  },
  recheck: null,
};

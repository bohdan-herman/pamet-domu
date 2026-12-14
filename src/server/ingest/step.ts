import "server-only";
import type { StepRef } from "@/server/dal/ingest";
import type { Viewer } from "@/server/db/rls";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage, IngestStepName } from "@/server/queue/messages";
import type { PipelineDeps } from "./pipeline";

/** Per-step time budget (M2.4): a step that runs longer is retried later. */
export const STEP_BUDGET_MS = 60_000;

/** A claimed step of one document version, run as the uploader. */
export type Claimed = StepRef & {
  stepId: string;
  attempt: number;
  buildingId: string;
  viewer: Viewer;
  message: IngestMessage;
};

/** The result of one step body: done (with the next step queued), or an error code. */
export type StepResult =
  { ok: true; next: IngestStepName | null } | { ok: false; code: string; transient: boolean };

export const permanent = (code: string): StepResult => ({ ok: false, code, transient: false });
export const transient = (code: string): StepResult => ({ ok: false, code, transient: true });

export type StepBody = (
  step: Claimed,
  nextRunId: string,
  deps: PipelineDeps,
  log: Logger,
) => Promise<StepResult>;

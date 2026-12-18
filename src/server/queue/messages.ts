import "server-only";
import { z } from "zod";

/**
 * Operator diagnostics (M0.6 queue spike): `echo` and `fail` (retries and
 * the DLQ). The M0.9 `pdf_text` CPU probe was retired in M2: real
 * ingestion measures the parse, and unpdf now lives only in the app bundle.
 */
export const DiagnosticProbe = z.discriminatedUnion("name", [
  z.object({ name: z.literal("echo") }),
  z.object({ name: z.literal("fail") }),
]);
export type DiagnosticProbe = z.infer<typeof DiagnosticProbe>;

/** In pipeline order; `verify` of the enum runs inside `extract` (deterministic, no I/O). */
export const INGEST_STEPS = [
  "text",
  "classify",
  "chunk_embed",
  "extract",
  "recheck",
  "derive",
] as const;
export const IngestStepName = z.enum(INGEST_STEPS);
export type IngestStepName = z.infer<typeof IngestStepName>;

/**
 * One ingestion step of one document version (architecture § 9.3). The step
 * runs as `actorUserId`, the board member who uploaded the document, under
 * RLS; it is claimed idempotently in ingest_steps, so a duplicate delivery
 * does no work.
 */
export const IngestMessage = z.object({
  v: z.literal(1),
  kind: z.literal("ingest"),
  requestId: z.uuid(),
  documentId: z.uuid(),
  buildingId: z.uuid(),
  actorUserId: z.uuid(),
  contentVersion: z.number().int().min(1),
  step: IngestStepName,
  /** One id per enqueue; the claim records it, so logs can tell attempts apart. */
  runId: z.uuid(),
});
export type IngestMessage = z.infer<typeof IngestMessage>;

export const QueueMessage = z.discriminatedUnion("kind", [
  z.object({
    v: z.literal(1),
    kind: z.literal("diagnostic"),
    requestId: z.uuid(),
    probe: DiagnosticProbe,
  }),
  IngestMessage,
]);
export type QueueMessage = z.infer<typeof QueueMessage>;

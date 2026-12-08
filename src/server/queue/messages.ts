import "server-only";
import { z } from "zod";

/** Queue messages are capped at 128 KB; base64 adds a third. */
export const MAX_PROBE_PDF_BYTES = 90 * 1024;

/**
 * Operator diagnostics (M0.6 queue spike, M0.9 CPU probe). The ingestion
 * messages of M2 join this union under their own `kind`.
 */
export const DiagnosticProbe = z.discriminatedUnion("name", [
  z.object({ name: z.literal("echo") }),
  z.object({ name: z.literal("fail") }),
  z.object({
    name: z.literal("pdf_text"),
    pdfBase64: z.base64().max(Math.ceil(MAX_PROBE_PDF_BYTES / 3) * 4),
  }),
]);
export type DiagnosticProbe = z.infer<typeof DiagnosticProbe>;

export const QueueMessage = z.object({
  v: z.literal(1),
  kind: z.literal("diagnostic"),
  requestId: z.uuid(),
  probe: DiagnosticProbe,
});
export type QueueMessage = z.infer<typeof QueueMessage>;

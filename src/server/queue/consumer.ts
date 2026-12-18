import "server-only";
import type { Dispatch } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";
import { runDiagnostic } from "./diagnostics";
import { QueueMessage } from "./messages";

/** Statuses of /api/internal/ingest that mean "try again later". */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAY_SECONDS = 30;

/**
 * queue() handler of the Worker (ADR 0001, 0011). Each message is acked or
 * retried on its own; after `max_retries` Queues moves it to the DLQ.
 * Ingestion steps run inside the app (internal dispatch), which answers 2xx
 * when the step is done, skipped or failed for good, and 503 to retry.
 */
export async function handleQueue(batch: MessageBatch<unknown>, dispatch: Dispatch): Promise<void> {
  for (const message of batch.messages) {
    const log = createLogger({
      queue: batch.queue,
      messageId: message.id,
      attempts: message.attempts,
    });
    const parsed = QueueMessage.safeParse(message.body);
    if (!parsed.success) {
      // A malformed message cannot succeed on retry: record it and drop it.
      log.error("queue.message.invalid");
      message.ack();
      continue;
    }

    const body = parsed.data;
    const messageLog = log.child({ requestId: body.requestId });
    try {
      if (body.kind === "diagnostic") {
        runDiagnostic(body.probe, messageLog);
        message.ack();
        continue;
      }
      const response = await dispatch("/api/internal/ingest", body, body.requestId);
      if (RETRYABLE.has(response.status)) {
        messageLog.warn("queue.ingest.retry", { status: response.status, step: body.step });
        message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
      } else {
        if (!response.ok) messageLog.error("queue.ingest.rejected", { status: response.status });
        message.ack();
      }
    } catch (error) {
      messageLog.warn("queue.message.retry", { error });
      message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
    }
  }
}

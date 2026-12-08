import "server-only";
import { createLogger } from "@/server/platform/logger";
import { runDiagnostic } from "./diagnostics";
import { QueueMessage } from "./messages";

/**
 * queue() handler of the Worker (ADR 0001, 0011). Each message is acked or
 * retried on its own; after `max_retries` Queues moves it to the DLQ.
 */
export async function handleQueue(batch: MessageBatch<unknown>): Promise<void> {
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

    const messageLog = log.child({ requestId: parsed.data.requestId });
    try {
      await runDiagnostic(parsed.data.probe, messageLog);
      message.ack();
    } catch (error) {
      messageLog.warn("queue.message.retry", { error });
      message.retry();
    }
  }
}

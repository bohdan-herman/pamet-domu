import "server-only";
import type { Logger } from "@/server/platform/logger";
import type { DiagnosticProbe } from "./messages";

/**
 * Runs one operator probe in the queue consumer. `fail` throws on purpose so
 * the message is retried and finally lands in the dead-letter queue (DLQ
 * wiring check).
 */
export function runDiagnostic(probe: DiagnosticProbe, log: Logger): void {
  switch (probe.name) {
    case "echo":
      log.info("diagnostic.echo");
      return;
    case "fail":
      throw new Error("Diagnostic failure requested");
  }
}

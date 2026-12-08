import "server-only";
import type { Logger } from "@/server/platform/logger";
import type { DiagnosticProbe } from "./messages";

/**
 * Runs one operator probe in the queue consumer. `fail` throws on purpose so
 * the message is retried and finally lands in the dead-letter queue (DLQ
 * wiring check). `pdf_text` parses a PDF with unpdf to measure consumer CPU.
 */
export async function runDiagnostic(probe: DiagnosticProbe, log: Logger): Promise<void> {
  switch (probe.name) {
    case "echo":
      log.info("diagnostic.echo");
      return;
    case "fail":
      throw new Error("Diagnostic failure requested");
    case "pdf_text": {
      // Loaded on demand: pdf.js is large and only the consumer needs it.
      const { extractText } = await import("unpdf");
      const bytes = Uint8Array.from(atob(probe.pdfBase64), (char) => char.charCodeAt(0));
      const { totalPages, text } = await extractText(bytes);
      const characters = text.reduce((sum, page) => sum + page.length, 0);
      log.info("diagnostic.pdf_text", { pages: totalPages, characters });
      return;
    }
  }
}

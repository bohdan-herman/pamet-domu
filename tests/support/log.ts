import { createLogger, type Logger } from "@/server/platform/logger";

/** A real logger whose JSON lines are kept for assertions instead of printed. */
export function capturedLogger(): { log: Logger; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  const log = createLogger({}, (line) => lines.push(JSON.parse(line) as Record<string, unknown>));
  return { log, lines };
}

import "server-only";
import { after } from "next/server";
import type { Logger } from "./logger";

/**
 * A server-sent events response (`data: <json>\n\n`) for a generator of
 * events. The generator is pumped from inside the request (so the data
 * layer keeps the request's context) until it ends, even if the reader went
 * away: whatever it stores or settles still happens. The pump is handed to
 * `after` (the Worker's waitUntil), so the runtime does not cancel it when
 * the client disconnects (security re-check N1); if it dies anyway, the
 * release job charges the reservation's estimate. An unexpected error
 * becomes the `failure` event, never a stack trace.
 */
export function sseResponse<E>(
  events: AsyncGenerator<E>,
  failure: E,
  log: Logger,
  name: string,
): Response {
  const encoder = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      open = false;
    },
    start(controller) {
      const send = (event: E) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          open = false;
        }
      };
      after(
        (async () => {
          try {
            for await (const event of events) send(event);
          } catch (error) {
            log.error(`${name}.stream.error`, {
              errorName: error instanceof Error ? error.name : "unknown",
            });
            send(failure);
          } finally {
            if (open) controller.close();
            open = false;
          }
        })(),
      );
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

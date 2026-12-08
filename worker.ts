// Custom Worker entry (ADR 0001): the OpenNext fetch handler wrapped with
// request ids, CSP nonces and security headers, plus the queue consumer and
// the scheduled handler in the same Worker.
import handler from "./.open-next/worker.js";
import { handleScheduled } from "./src/server/jobs/scheduled";
import { handleFetch } from "./src/server/platform/edge";
import { handleQueue } from "./src/server/queue/consumer";

export default {
  fetch: (request, env, ctx) => handleFetch(request, env, ctx, handler.fetch),
  queue: handleQueue,
  scheduled: handleScheduled,
} satisfies ExportedHandler<CloudflareEnv>;

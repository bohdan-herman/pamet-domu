// Custom Worker entry (ADR 0001): the OpenNext fetch handler wrapped with
// request ids, CSP nonces and security headers, plus the queue consumer and
// the scheduled handler in the same Worker. Queue and cron work runs inside
// the app through internal dispatch (src/server/platform/internal.ts), so
// this bundle stays small and the app's modules exist once.
import handler from "./.open-next/worker.js";
import { handleScheduled } from "./src/server/jobs/scheduled";
import { handleFetch } from "./src/server/platform/edge";
import { REQUEST_ID_HEADER } from "./src/server/platform/http";
import { INTERNAL_HEADER, internalToken, type Dispatch } from "./src/server/platform/internal";
import { handleQueue } from "./src/server/queue/consumer";

function dispatcher(env: CloudflareEnv, ctx: ExecutionContext): Dispatch {
  return async (path, body, requestId) => {
    const request = new Request(new URL(path, "https://internal.invalid"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [INTERNAL_HEADER]: await internalToken(env),
        [REQUEST_ID_HEADER]: requestId,
      },
      body: JSON.stringify(body),
    });
    return handler.fetch(request, env, ctx);
  };
}

export default {
  fetch: (request, env, ctx) => handleFetch(request, env, ctx, handler.fetch),
  queue: (batch, env, ctx) => handleQueue(batch, dispatcher(env, ctx)),
  scheduled: (controller, env, ctx) => handleScheduled(controller, dispatcher(env, ctx)),
} satisfies ExportedHandler<CloudflareEnv>;

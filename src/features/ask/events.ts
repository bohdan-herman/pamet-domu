import type { AskEvent } from "@/lib/ask";
import { readSseEvents } from "@/lib/sse";

/** The server-sent events of POST /api/chat. */
export const readAskEvents = (body: ReadableStream<Uint8Array>) => readSseEvents<AskEvent>(body);

import type { AskEvent } from "@/lib/ask";

/**
 * Reads the server-sent events of POST /api/chat (`data: <json>\n\n`).
 * The stream comes from our own origin and its shape is the server's
 * AskEvent; a line that is not an event object is skipped.
 */
export async function* readAskEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end = buffer.indexOf("\n\n");
    while (end >= 0) {
      const event = parseEvent(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) yield event;
      end = buffer.indexOf("\n\n");
    }
  }
  const last = parseEvent(buffer);
  if (last) yield last;
}

export function parseEvent(frame: string): AskEvent | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice("data: ".length))
    .join("\n");
  if (data === "") return null;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === "object" && value !== null && "type" in value
      ? (value as AskEvent)
      : null;
  } catch {
    return null;
  }
}

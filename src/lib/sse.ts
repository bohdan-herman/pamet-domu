/**
 * Reads server-sent events (`data: <json>\n\n`) from our own routes
 * (POST /api/chat, the drafted reply). The shape is the server's event type;
 * a frame that is not an event object is skipped.
 */
export async function* readSseEvents<E extends { type: string }>(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<E> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end = buffer.indexOf("\n\n");
    while (end >= 0) {
      const event = parseSseEvent<E>(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) yield event;
      end = buffer.indexOf("\n\n");
    }
  }
  const last = parseSseEvent<E>(buffer);
  if (last) yield last;
}

export function parseSseEvent<E extends { type: string }>(frame: string): E | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice("data: ".length))
    .join("\n");
  if (data === "") return null;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === "object" && value !== null && "type" in value ? (value as E) : null;
  } catch {
    return null;
  }
}

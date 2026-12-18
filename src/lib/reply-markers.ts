/**
 * The `[n]` source markers of a drafted reply, kept atomic inside a plain
 * textarea (design review M8, verdict (b)): a marker is deleted whole, the
 * first Backspace or Delete next to it selects it and the second removes
 * it, typing inside one is refused, and a selection that cuts a marker is
 * widened to the whole marker. Pure functions; the composer wires them to
 * `beforeinput`.
 */

export interface MarkerSpan {
  n: number;
  start: number;
  /** Exclusive. */
  end: number;
}

const MARKER = /\[(\d{1,2})\]/g;
/** An opening bracket and digits that no longer close: "[1" left by an edit. */
const BROKEN = /\[\d{1,2}(?![\d\]])/g;

export function markerSpans(text: string): MarkerSpan[] {
  return [...text.matchAll(MARKER)].map((m) => ({
    n: Number(m[1]),
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** The selection widened so that it never cuts a marker in two. */
export function widenToMarkers(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } {
  let from = start;
  let to = end;
  for (const span of markerSpans(text)) {
    if (span.start < from && from < span.end) from = span.start;
    if (span.start < to && to < span.end) to = span.end;
  }
  return { start: from, end: to };
}

export type MarkerEdit =
  /** Let the browser do it. */
  | { kind: "allow" }
  /** Refuse the input (typing inside a marker). */
  | { kind: "block" }
  /** Select this range instead (the first press next to a marker). */
  | { kind: "select"; start: number; end: number }
  /** Replace the text and put the caret here. */
  | { kind: "replace"; text: string; caret: number };

const DELETE_BACKWARD = new Set([
  "deleteContentBackward",
  "deleteWordBackward",
  "deleteSoftLineBackward",
  "deleteHardLineBackward",
]);
const DELETE_FORWARD = new Set([
  "deleteContentForward",
  "deleteWordForward",
  "deleteSoftLineForward",
  "deleteHardLineForward",
]);

/**
 * What one `beforeinput` does to the markers. `selection` is the textarea's
 * selection before the input; `data` is the inserted text, if any.
 */
export function markerEdit(
  text: string,
  selection: { start: number; end: number },
  inputType: string,
  data: string | null,
): MarkerEdit {
  const spans = markerSpans(text);
  const { start, end } = selection;
  const collapsed = start === end;
  const exact = spans.some((s) => s.start === start && s.end === end);
  const deleting = DELETE_BACKWARD.has(inputType) || DELETE_FORWARD.has(inputType);

  if (deleting) {
    // A selected marker (the second press, or a deliberate selection): delete it whole.
    if (exact) return { kind: "allow" };
    if (collapsed) {
      const touching = DELETE_BACKWARD.has(inputType)
        ? spans.find((s) => s.start < start && start <= s.end)
        : spans.find((s) => s.start <= start && start < s.end);
      return touching
        ? { kind: "select", start: touching.start, end: touching.end }
        : { kind: "allow" };
    }
    const wide = widenToMarkers(text, start, end);
    if (wide.start === start && wide.end === end) return { kind: "allow" };
    return {
      kind: "replace",
      text: text.slice(0, wide.start) + text.slice(wide.end),
      caret: wide.start,
    };
  }

  if (inputType.startsWith("insert")) {
    if (collapsed) {
      const inside = spans.some((s) => s.start < start && start < s.end);
      return inside ? { kind: "block" } : { kind: "allow" };
    }
    if (exact) return { kind: "allow" };
    const wide = widenToMarkers(text, start, end);
    if (wide.start === start && wide.end === end) return { kind: "allow" };
    const inserted = (data ?? "").replace(/\r\n?/g, "\n");
    return {
      kind: "replace",
      text: text.slice(0, wide.start) + inserted + text.slice(wide.end),
      caret: wide.start + inserted.length,
    };
  }
  return { kind: "allow" };
}

/**
 * Markers that lead nowhere: a number with no source, or a broken "[n"
 * left by an edit that bypassed the input handler (IME, drag and drop).
 * Each blocks sending until it is fixed.
 */
export function orphanMarkers(text: string, sources: readonly number[]): string[] {
  const known = new Set(sources);
  const orphans = markerSpans(text)
    .filter((s) => !known.has(s.n))
    .map((s) => text.slice(s.start, s.end));
  const broken = [...text.matchAll(BROKEN)].map((m) => m[0]);
  return [...new Set([...orphans, ...broken])];
}

/**
 * The sources an edit took the last marker of (two-way reconciliation):
 * cited before, no longer cited after.
 */
export function droppedSources(before: string, after: string): number[] {
  const now = new Set(markerSpans(after).map((s) => s.n));
  return [...new Set(markerSpans(before).map((s) => s.n))].filter((n) => !now.has(n));
}

/**
 * "Vrátit" after a source lost its last marker: the text from before the
 * edit when nothing changed since, else the markers put back where they
 * were (clamped to the current text).
 */
export function restoreMarkers(before: string, after: string, current: string, n: number): string {
  if (current === after) return before;
  let restored = current;
  const spans = markerSpans(before)
    .filter((s) => s.n === n)
    .reverse();
  for (const span of spans) {
    // Never inside another marker.
    const at = widenToMarkers(restored, Math.min(span.start, restored.length), 0).start;
    restored = `${restored.slice(0, at)}[${n}]${restored.slice(at)}`;
  }
  return restored;
}

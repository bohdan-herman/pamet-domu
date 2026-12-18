import { MARKER_PATTERN } from "./ask";

/**
 * The restricted Markdown of answers (C§22.3, threat model LLM05): model
 * output is parsed into a tiny tree that React renders as text, never as
 * HTML. Paragraphs, lists, bold, italic and citation markers survive;
 * headings become bold paragraphs; tables become plain lines; images keep
 * only their alt text (nothing is ever fetched); a link is kept only to a
 * page of the current building (`/cs/b/<building>/…`), any other link
 * shows its text alone. Pure.
 */
export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "cite"; n: number }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "p"; children: Inline[] }
  | { type: "ul"; items: Inline[][] }
  | { type: "ol"; items: Inline[][] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** Where links may point: the building whose pages an answer may link to. */
export interface LinkScope {
  buildingId: string;
}

export function parseMarkdown(source: string, scope: LinkScope | null = null): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  // A holder, not a `let`: TypeScript does not follow assignments made
  // inside the flush closures.
  const open: { list: { type: "ul" | "ol"; items: string[] } | null } = { list: null };

  const flushParagraph = () => {
    if (paragraph.length > 0)
      blocks.push({ type: "p", children: parseInline(paragraph.join(" "), scope) });
    paragraph = [];
  };
  const flushList = () => {
    if (open.list)
      blocks.push({
        type: open.list.type,
        items: open.list.items.map((item) => parseInline(item, scope)),
      });
    open.list = null;
  };

  for (const rawLine of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trimEnd();
    if (line.trim() === "" || TABLE_RULE.test(line)) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "p",
        children: [{ type: "strong", children: parseInline(heading[1] ?? "", scope) }],
      });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      flushParagraph();
      const type = bullet ? "ul" : "ol";
      if (open.list?.type !== type) flushList();
      open.list ??= { type, items: [] };
      open.list.items.push(item[1] ?? "");
      continue;
    }
    if (open.list && /^\s{2,}\S/.test(rawLine)) {
      // A wrapped list item continues the last item.
      const last = open.list.items.length - 1;
      open.list.items[last] = `${open.list.items[last] ?? ""} ${line.trim()}`;
      continue;
    }
    flushList();
    // Table rows read as plain lines; their pipes go.
    paragraph.push(line.trim().startsWith("|") ? line.replace(/\|/g, " ").trim() : line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

const MARKER = MARKER_PATTERN.source;
const INLINE = new RegExp(
  [
    `(?<cite>${MARKER})`,
    String.raw`!\[(?<alt>[^\]]*)\]\([^)]*\)`,
    String.raw`\[(?<label>[^\]]+)\]\((?<href>[^)\s]*)[^)]*\)`,
    String.raw`\*\*(?<strong>.+?)\*\*`,
    String.raw`__(?<strong2>.+?)__`,
    String.raw`(?<![\p{L}\p{N}])\*(?<em>[^*\s](?:[^*]*[^*\s])?)\*`,
    String.raw`(?<![\p{L}\p{N}])_(?<em2>[^_\s](?:[^_]*[^_\s])?)_(?![\p{L}\p{N}])`,
    String.raw`\x60(?<code>[^\x60]+)\x60`,
  ].join("|"),
  "gu",
);

/**
 * Only a page of the given building: `/{cs|en}/b/<building>[/path][?query][#hash]`.
 * Never `//host`, a scheme, a backslash, a dot segment or an escaped
 * character in the path, so a link cannot reach the OAuth or auth routes
 * (security review L4).
 */
export function isBuildingPath(href: string, buildingId: string): boolean {
  const match =
    /^\/(?:cs|en)\/b\/(?<building>[0-9a-f-]{36})(?:\/[\w-]+)*\/?(?:\?[^\s\\#]*)?(?:#[^\s\\]*)?$/.exec(
      href,
    );
  return match?.groups?.building === buildingId;
}

export function parseInline(text: string, scope: LinkScope | null = null): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push({ type: "text", text: text.slice(last, match.index) });
    last = match.index + match[0].length;
    const g = match.groups ?? {};
    if (g.cite !== undefined) {
      const n = Number(/\d+/.exec(g.cite)?.[0]);
      out.push({ type: "cite", n });
    } else if (g.alt !== undefined) {
      if (g.alt) out.push({ type: "text", text: g.alt });
    } else if (g.label !== undefined) {
      const children = parseInline(g.label, scope);
      if (g.href && scope && isBuildingPath(g.href, scope.buildingId))
        out.push({ type: "link", href: g.href, children });
      else out.push(...children);
    } else if (g.strong !== undefined || g.strong2 !== undefined) {
      out.push({ type: "strong", children: parseInline(g.strong ?? g.strong2 ?? "", scope) });
    } else if (g.em !== undefined || g.em2 !== undefined) {
      out.push({ type: "em", children: parseInline(g.em ?? g.em2 ?? "", scope) });
    } else if (g.code !== undefined) {
      out.push({ type: "text", text: g.code });
    }
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** Plain text of inline nodes (copy, labels). */
export const inlineText = (nodes: Inline[]): string =>
  nodes
    .map((node) =>
      node.type === "text"
        ? node.text
        : node.type === "cite"
          ? `[${node.n}]`
          : inlineText(node.children),
    )
    .join("");

import { LockKeyhole } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Citation } from "@/lib/ask";
import { parseMarkdown, type Block, type Inline } from "@/lib/markdown";
import { fill, type AskLabels } from "../labels";

/**
 * An answer's Markdown as React nodes (C§22.3): the first paragraph is the
 * verdict (`lead`); markers are citation buttons (C§22.4). Text is always
 * text: the parser never yields HTML.
 */
export function MarkdownView({
  content,
  buildingId,
  citations,
  labels,
  onCite,
}: {
  content: string;
  /** Links are kept only to this building's pages (security review L4). */
  buildingId: string;
  citations: Citation[];
  labels: AskLabels;
  onCite: (n: number) => void;
}) {
  const blocks = parseMarkdown(content, { buildingId });
  const byNumber = new Map(citations.map((c) => [c.n, c]));
  const inline = (nodes: Inline[], key: string): ReactNode[] =>
    nodes.map((node, index) => {
      const k = `${key}.${index}`;
      switch (node.type) {
        case "text":
          return node.text;
        case "strong":
          return <strong key={k}>{inline(node.children, k)}</strong>;
        case "em":
          return <em key={k}>{inline(node.children, k)}</em>;
        case "link":
          return (
            <Link
              key={k}
              href={node.href}
              className="font-medium text-accent-ink underline underline-offset-2"
            >
              {inline(node.children, k)}
            </Link>
          );
        case "cite": {
          const citation = byNumber.get(node.n);
          return citation ? (
            <CiteButton key={k} citation={citation} labels={labels} onCite={onCite} />
          ) : null;
        }
      }
    });

  return blocks.map((block: Block, index) => {
    const key = `b${index}`;
    if (block.type === "p") {
      return (
        <p key={key} className={index === 0 ? "text-lead font-medium" : "mt-3 text-base"}>
          {inline(block.children, key)}
        </p>
      );
    }
    const List = block.type === "ul" ? "ul" : "ol";
    return (
      <List
        key={key}
        className={`mt-2 space-y-1.5 pl-5 text-base marker:text-ink-faint ${
          block.type === "ul" ? "list-disc" : "list-decimal"
        }`}
      >
        {block.items.map((item, i) => (
          <li key={`${key}.${i}`}>{inline(item, `${key}.${i}`)}</li>
        ))}
      </List>
    );
  });
}

export function CiteButton({
  citation,
  labels,
  onCite,
}: {
  citation: Citation;
  labels: AskLabels;
  onCite: (n: number) => void;
}) {
  const label = citation.revoked
    ? fill(labels.cite.revoked, { n: citation.n })
    : fill(labels.cite.label, { n: citation.n, title: citation.title, page: citation.page });
  return (
    <button
      type="button"
      className="cite"
      data-vis={citation.visibility === "board" ? "board" : undefined}
      data-revoked={citation.revoked ? "" : undefined}
      title={citation.revoked ? labels.source.revoked : undefined}
      aria-label={
        citation.visibility === "board" && !citation.revoked
          ? fill(labels.cite.boardOnly, { label })
          : label
      }
      onClick={() => onCite(citation.n)}
    >
      {citation.visibility === "board" && !citation.revoked ? (
        <LockKeyhole aria-hidden strokeWidth={2} />
      ) : null}
      {citation.n}
    </button>
  );
}

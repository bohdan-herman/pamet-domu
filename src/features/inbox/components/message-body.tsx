import { Lock } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import type { Citation } from "@/lib/ask";

export interface MessageBodyLabels {
  privateSource: string;
  privateSourceHint: string;
  /** "Zdroj {n}: {title}" */
  citation: string;
  /** "s. {page}" */
  page: string;
}

const MARKER = /(\d{1,2})/;

/**
 * A thread message as plain text (no Markdown, no links from the text):
 * stored citation markers become chips (C§22.4) that open the cited page
 * with the passage marked. A source the reader may not see is a
 * non-clickable "Neveřejný zdroj" chip without its title (04-screens § 11).
 */
export function MessageBody({
  base,
  body,
  citations,
  labels,
}: {
  /** `/cs/b/:id` */
  base: string;
  body: string;
  citations: Citation[];
  labels: MessageBodyLabels;
}) {
  const byN = new Map(citations.map((c) => [c.n, c]));
  const parts = body.split(MARKER);
  return (
    <p className="text-base whitespace-pre-wrap text-ink">
      {parts.map((part, index) => {
        if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
        const citation = byN.get(Number(part));
        if (!citation) return null;
        return <CitationChip key={index} base={base} citation={citation} labels={labels} />;
      })}
    </p>
  );
}

export function CitationChip({
  base,
  citation,
  labels,
}: {
  base: string;
  citation: Citation;
  labels: MessageBodyLabels;
}) {
  if (citation.revoked) {
    return (
      <span className="cite cursor-default" title={labels.privateSourceHint}>
        <Lock aria-hidden className="size-3" strokeWidth={1.75} />
        <span className="sr-only">{labels.privateSource}</span>
        <span aria-hidden>{citation.n}</span>
      </span>
    );
  }
  return (
    <Link
      className="cite"
      href={`${base}/documents/${citation.documentId}?page=${citation.page}&hl=${citation.charStart}-${citation.charEnd}`}
      aria-label={labels.citation
        .replace("{n}", String(citation.n))
        .replace("{title}", citation.title)}
    >
      {citation.visibility === "board" ? (
        <Lock aria-hidden className="size-3" strokeWidth={1.75} />
      ) : null}
      {citation.n}
    </Link>
  );
}

/** The sources under a board reply: number, title, page; private ones without a title. */
export function MessageSources({
  base,
  citations,
  labels,
}: {
  base: string;
  citations: Citation[];
  labels: MessageBodyLabels;
}) {
  if (citations.length === 0) return null;
  return (
    <ol className="mt-3 flex flex-col gap-1 border-t border-line pt-2">
      {citations.map((c) => (
        <li key={c.n} className="flex items-baseline gap-2 text-caption text-ink-muted">
          <span className="w-4 shrink-0 text-right font-semibold tabular-nums">{c.n}</span>
          {c.revoked ? (
            <span>{labels.privateSource}</span>
          ) : (
            <Link
              href={`${base}/documents/${c.documentId}?page=${c.page}&hl=${c.charStart}-${c.charEnd}`}
              className="underline-offset-2 hover:underline"
            >
              {c.title}
              {c.heading ? `, ${c.heading}` : ""} · {labels.page.replace("{page}", String(c.page))}
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}

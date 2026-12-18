"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/**
 * The MCP address with [Kopírovat] (04-screens § 15). The text stays
 * selectable for browsers without clipboard access; the confirmation is
 * announced politely.
 */
export function CopyText({
  text,
  labels,
}: {
  text: string;
  labels: { copy: string; copied: string; address: string };
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code
        aria-label={labels.address}
        className="rounded-control border border-line bg-surface px-3 py-2 font-mono text-sm break-all select-all"
      >
        {text}
      </code>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() =>
          void navigator.clipboard
            .writeText(text)
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        {copied ? (
          <Check aria-hidden strokeWidth={1.75} />
        ) : (
          <Copy aria-hidden strokeWidth={1.75} />
        )}
        {copied ? labels.copied : labels.copy}
      </button>
      <span role="status" className="sr-only">
        {copied ? labels.copied : ""}
      </span>
    </div>
  );
}

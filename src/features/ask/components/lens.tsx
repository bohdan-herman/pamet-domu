import { History } from "lucide-react";
import type { LensPassage } from "@/lib/ask";
import { typeset } from "@/lib/typeset";
import { VisibilityMark, rowEdgeClass } from "@/features/documents/components/visibility-mark";
import { fill, plural, type AskLabels } from "../labels";
import type { AskerScope } from "../types";

export const visibilityLabel = (
  labels: AskLabels,
  passage: Pick<LensPassage, "visibility" | "unitLabel">,
) =>
  passage.visibility === "unit"
    ? fill(labels.vis.unit, { unit: passage.unitLabel ?? "" })
    : labels.vis[passage.visibility];

/**
 * The permission lens (C§22.7): the evidence set in one sentence, then the
 * passages the model was given, in rank order, never their text. It lists
 * only what the asker may see, because retrieval never saw anything else.
 */
export function Lens({
  locale,
  scope,
  searchedDocuments,
  passages,
  labels,
}: {
  locale: string;
  scope: AskerScope;
  searchedDocuments: number | null;
  passages: LensPassage[];
  labels: AskLabels;
}) {
  const documents = plural(locale, searchedDocuments ?? 0, labels.plural.documents);
  const sentence =
    scope.role === "board"
      ? fill(labels.lens.board, { documents })
      : scope.unitLabels.length > 0
        ? fill(labels.lens.ownerUnits, { units: scope.unitLabels.join(", "), documents })
        : fill(labels.lens.owner, { documents });
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {typeset(locale === "en" ? "en" : "cs", sentence)}{" "}
        {passages.length > 0
          ? fill(labels.lens.given, {
              passages: plural(locale, passages.length, labels.plural.passages),
            })
          : labels.lens.none}
      </p>
      {passages.length > 0 ? (
        <ol className="flex flex-col">
          {passages.map((passage) => (
            <li
              key={passage.chunkId}
              className={`grid grid-cols-[1.75rem_1fr] gap-x-2 border-t border-line py-2.5 pl-3 ${rowEdgeClass(passage.visibility)}`}
            >
              <span className="text-caption text-ink-muted tabular-nums">{passage.rank}.</span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm">
                  <span className="font-medium">{passage.title}</span>{" "}
                  <span className="text-ink-muted">
                    · {fill(labels.source.page, { page: passage.page })}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {passage.cited !== null ? (
                    <span className="badge badge-info">
                      {fill(labels.lens.cited, { n: passage.cited })}
                    </span>
                  ) : (
                    <span className="text-caption text-ink-muted">{labels.lens.unused}</span>
                  )}
                  {passage.superseded ? (
                    <span className="badge badge-neutral">
                      <History aria-hidden strokeWidth={1.75} />
                      {labels.source.superseded}
                    </span>
                  ) : null}
                  {scope.role === "board" || passage.visibility !== "owners" ? (
                    <VisibilityMark
                      visibility={passage.visibility}
                      label={visibilityLabel(labels, passage)}
                    />
                  ) : null}
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

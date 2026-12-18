"use client";

import type { Locale } from "@/i18n/routing";
import { decideSupersessionAction } from "../actions";
import { ReviewActionButton } from "./review-action-button";

/**
 * "Nahrazuje usnesení č. 4 starší usnesení č. 2?" (04-screens § 8): both
 * texts side by side on desktop, stacked on phones; [Ano, nahrazuje] [Ne].
 */
export function SupersessionPrompt({
  locale,
  buildingId,
  resolutionId,
  current,
  candidates,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  resolutionId: string;
  current: string;
  candidates: { id: string; label: string; text: string; question: string }[];
  labels: { supersedes: string; keeps: string };
}) {
  return (
    <div className="flex flex-col gap-4">
      {candidates.map((c) => (
        <div key={c.id} className="flex flex-col gap-3 rounded-container border border-line p-4">
          <p className="text-sm font-semibold">{c.question}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <blockquote className="quote line-clamp-6 text-sm">„{current}“</blockquote>
            <blockquote className="quote line-clamp-6 text-sm text-ink-muted">
              „{c.text}“
            </blockquote>
          </div>
          <div className="flex flex-wrap gap-2">
            <ReviewActionButton
              className="btn btn-secondary btn-sm"
              action={() =>
                decideSupersessionAction({ buildingId, resolutionId, supersedesId: c.id }, locale)
              }
            >
              {labels.supersedes}
            </ReviewActionButton>
          </div>
        </div>
      ))}
      <div>
        <ReviewActionButton
          className="btn btn-quiet btn-sm"
          action={() =>
            decideSupersessionAction({ buildingId, resolutionId, supersedesId: null }, locale)
          }
        >
          {labels.keeps}
        </ReviewActionButton>
      </div>
    </div>
  );
}

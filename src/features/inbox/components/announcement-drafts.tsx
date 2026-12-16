"use client";

import { PenLine } from "lucide-react";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/form-alert";
import { toast } from "@/components/ui/toaster";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";
import { discardDraftAction } from "../actions";
import {
  AnnouncementDialog,
  type AnnouncementFormLabels,
  type DraftToPublish,
} from "./announcement-dialog";

export interface AnnouncementDraftLabels {
  title: string;
  note: string;
  provenance: string;
  discard: string;
  discardTitle: string;
  discardBody: string;
  discardConfirm: string;
  keep: string;
}

export interface DraftRow extends DraftToPublish {
  /** Already formatted on the server ("15. 12. 2026"). */
  draftedOn: string;
}

/**
 * Drafts an assistant left through MCP `draft_announcement` (M6.3): the
 * board only, marked as provisional AI output (dashed edge, "Návrh AI",
 * 02-design-system § 8.3). Publishing goes through the normal dialog and
 * its preview; nothing an assistant writes reaches owners on its own.
 */
export function AnnouncementDrafts({
  locale,
  buildingId,
  unitCount,
  drafts,
  labels,
  formLabels,
}: {
  locale: Locale;
  buildingId: string;
  unitCount: number;
  drafts: DraftRow[];
  labels: AnnouncementDraftLabels;
  formLabels: AnnouncementFormLabels;
}) {
  return (
    <section
      aria-labelledby="announcement-drafts"
      className="mb-6 flex max-w-reading flex-col gap-3"
    >
      <div>
        <h2 id="announcement-drafts" className="text-lead font-semibold">
          {labels.title}
        </h2>
        <p className="text-sm text-ink-muted">{labels.note}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className="rounded-container border border-dashed border-line-strong bg-surface p-4"
          >
            <article aria-labelledby={`draft-${draft.id}`} className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-caption text-ink-muted">
                <PenLine aria-hidden className="size-3.5" strokeWidth={1.75} />
                {labels.provenance} · {draft.draftedOn}
              </p>
              <h3 id={`draft-${draft.id}`} className="font-semibold">
                {draft.title}
              </h3>
              <p className="line-clamp-4 text-sm whitespace-pre-wrap">{draft.body}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <AnnouncementDialog
                  locale={locale}
                  buildingId={buildingId}
                  unitCount={unitCount}
                  labels={formLabels}
                  draft={draft}
                />
                <DiscardDraft
                  locale={locale}
                  buildingId={buildingId}
                  draftId={draft.id}
                  labels={labels}
                />
              </div>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DiscardDraft({
  locale,
  buildingId,
  draftId,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  draftId: string;
  labels: AnnouncementDraftLabels;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  usePageshowReset(() => setConfirming(false));

  const discard = () =>
    startTransition(async () => {
      const result = await discardDraftAction(locale, { buildingId, draftId });
      setConfirming(false);
      if (!result.ok) return setError(result.message);
      setError(null);
      toast(result.message);
    });

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(true)}>
        {labels.discard}
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={labels.discardTitle}
        body={labels.discardBody}
        keep={labels.keep}
        confirm={labels.discardConfirm}
        pending={pending}
        onConfirm={discard}
      />
      {error ? (
        <div className="basis-full">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
    </>
  );
}

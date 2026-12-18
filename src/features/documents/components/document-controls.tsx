"use client";

import { useActionState, useState } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Locale } from "@/i18n/routing";
import type { Visibility } from "@/lib/documents";
import { IDLE } from "@/lib/form-state";
import { retryDocumentAction, setPublishedAction, setVisibilityAction } from "../actions";

export interface DocumentControlsLabels {
  audience: string;
  visBoard: string;
  visOwners: string;
  visUnit: string;
  unit: string;
  unitChoose: string;
  save: string;
  publication: string;
  publish: string;
  unpublish: string;
  publishHint: string;
  publishedHint: string;
  notReady: string;
  retry: string;
}

type Props = {
  locale: Locale;
  buildingId: string;
  documentId: string;
  visibility: Visibility;
  unitId: string | null;
  published: boolean;
  publishable: boolean;
  /** Review is still open: "Zkontrolovat" is the page's one primary (M8, m-2). */
  reviewPending?: boolean;
  failed: boolean;
  units: { id: string; label: string }[];
  labels: DocumentControlsLabels;
};

/**
 * The board's controls on a document (04-screens § 6 detail): who sees it,
 * publication (a separate step; owners see nothing before it) and retry for
 * a failed document. Each is its own form with its own message.
 */
export function DocumentControls(props: Props) {
  const { locale, buildingId, documentId, labels } = props;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="buildingId" value={buildingId} />
      <input type="hidden" name="documentId" value={documentId} />
    </>
  );
  return (
    <div className="flex flex-col gap-6">
      {props.failed ? <RetryForm hidden={hidden} locale={locale} label={labels.retry} /> : null}
      <VisibilityForm {...props} hidden={hidden} />
      <PublishForm {...props} hidden={hidden} />
    </div>
  );
}

function RetryForm({
  hidden,
  locale,
  label,
}: {
  hidden: React.ReactNode;
  locale: Locale;
  label: string;
}) {
  const [state, action] = useActionState(retryDocumentAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      {hidden}
      <SubmitButton variant="secondary" className="self-start">
        {label}
      </SubmitButton>
      <FormAlert state={state} locale={locale} />
    </form>
  );
}

function VisibilityForm({ hidden, ...props }: Props & { hidden: React.ReactNode }) {
  const { labels, locale } = props;
  const [state, action] = useActionState(setVisibilityAction, IDLE);
  const [visibility, setVisibility] = useState<Visibility>(props.visibility);
  const options: { value: Visibility; label: string }[] = [
    { value: "board", label: labels.visBoard },
    { value: "owners", label: labels.visOwners },
    { value: "unit", label: labels.visUnit },
  ];
  return (
    <form action={action} noValidate className="flex flex-col gap-3">
      {hidden}
      <fieldset className="flex flex-col">
        <legend className="field-label mb-1.5">{labels.audience}</legend>
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-(--tap-min) pointer-coarse:text-base"
          >
            <input
              type="radio"
              name="visibility"
              value={option.value}
              checked={visibility === option.value}
              onChange={() => setVisibility(option.value)}
              className="size-4.5 accent-accent"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {visibility === "unit" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="document-unit" className="field-label">
            {labels.unit}
          </label>
          <select
            id="document-unit"
            name="unitId"
            className="input"
            defaultValue={props.unitId ?? ""}
          >
            <option value="">{labels.unitChoose}</option>
            {props.units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <SubmitButton variant="secondary" className="self-start">
        {labels.save}
      </SubmitButton>
      <FormAlert state={state} locale={locale} />
    </form>
  );
}

function PublishForm({ hidden, ...props }: Props & { hidden: React.ReactNode }) {
  const { labels, locale } = props;
  const [state, action] = useActionState(setPublishedAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      {hidden}
      <input type="hidden" name="published" value={props.published ? "false" : "true"} />
      <h3 className="field-label">{labels.publication}</h3>
      <p className="text-sm text-ink-muted">
        {props.published
          ? labels.publishedHint
          : props.publishable
            ? labels.publishHint
            : labels.notReady}
      </p>
      {props.published || props.publishable ? (
        <SubmitButton
          variant={props.published || props.reviewPending ? "secondary" : "primary"}
          className="self-start"
        >
          {props.published ? labels.unpublish : labels.publish}
        </SubmitButton>
      ) : null}
      <FormAlert state={state} locale={locale} />
    </form>
  );
}

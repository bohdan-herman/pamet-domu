"use client";

import { Dialog } from "@base-ui/react/dialog";
import { LoaderCircle, Megaphone, X } from "lucide-react";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Alert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { FieldError } from "@/components/ui/text-field";
import { toast } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { formatDate } from "@/lib/format";
import { BODY_MAX, SUBJECT_MAX } from "@/lib/inbox";
import { publishAnnouncementAction } from "../actions";
import { fill, plural } from "../labels";

type Forms = Record<"one" | "few" | "many" | "other", string>;

export interface AnnouncementFormLabels {
  open: string;
  title: string;
  titleField: string;
  body: string;
  validUntil: string;
  validUntilHint: string;
  preview: string;
  back: string;
  publish: Forms;
  previewNote: string;
  cancel: string;
  close: string;
  published: string;
  titleError: string;
  bodyError: string;
  dateError: string;
  validUntilShown: string;
  /** The trigger on an assistant's draft: "Upravit a zveřejnit". */
  openDraft: string;
  /** The dialog title for a draft: "Návrh oznámení". */
  draftTitle: string;
}

/** An assistant's draft (MCP `draft_announcement`) the board edits and publishes. */
export interface DraftToPublish {
  id: string;
  title: string;
  body: string;
}

/**
 * [Nové oznámení] (04-screens § 11, US-15): title ≤ 140, text ≤ 4 000, an
 * optional "valid until"; then a preview as owners will see it and
 * "Zveřejnit pro všech 48 jednotek". Published at once; no edits after.
 * With `draft` it opens on an assistant's draft, which publishing replaces.
 */
export function AnnouncementDialog({
  locale,
  buildingId,
  unitCount,
  labels,
  primary = false,
  draft,
}: {
  locale: Locale;
  buildingId: string;
  unitCount: number;
  labels: AnnouncementFormLabels;
  primary?: boolean;
  draft?: DraftToPublish;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const first = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSession((s) => s + 1);
      }}
    >
      <Dialog.Trigger
        className={`btn ${primary ? "btn-primary" : "btn-secondary"} ${draft ? "btn-sm" : ""}`}
      >
        {draft ? null : <Megaphone aria-hidden strokeWidth={1.75} />}
        {draft ? labels.openDraft : labels.open}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} initialFocus={first}>
          <AnnouncementForm
            key={session}
            locale={locale}
            buildingId={buildingId}
            unitCount={unitCount}
            labels={labels}
            firstRef={first}
            draft={draft}
            onDone={() => setOpen(false)}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AnnouncementForm({
  locale,
  buildingId,
  unitCount,
  labels,
  firstRef,
  draft,
  onDone,
}: {
  locale: Locale;
  buildingId: string;
  unitCount: number;
  labels: AnnouncementFormLabels;
  firstRef: React.RefObject<HTMLInputElement | null>;
  draft: DraftToPublish | undefined;
  onDone: () => void;
}) {
  const [values, setValues] = useState({
    title: draft?.title ?? "",
    body: draft?.body ?? "",
    validUntil: "",
  });
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const spinner = useDelayedSpinner(pending);

  const check = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    if (values.title.trim() === "" || values.title.length > SUBJECT_MAX)
      errors.title = labels.titleError;
    if (values.body.trim() === "" || values.body.length > BODY_MAX) errors.body = labels.bodyError;
    return errors;
  };

  const toPreview = (event: FormEvent) => {
    event.preventDefault();
    const errors = check();
    setFields(errors);
    const firstError = Object.keys(errors)[0];
    if (firstError) return document.getElementById(`announcement-${firstError}`)?.focus();
    setStep("preview");
  };

  const publish = () =>
    startTransition(async () => {
      const result = await publishAnnouncementAction(locale, {
        buildingId,
        ...values,
        ...(draft ? { draftId: draft.id } : {}),
      });
      if (!result.ok) {
        if (result.fields && Object.keys(result.fields).length > 0) {
          setFields(result.fields);
          setStep("edit");
        } else setMessage(result.message);
        return;
      }
      toast(result.message);
      onDone();
    });

  const header = (
    <div className="flex items-start justify-between gap-4">
      <Dialog.Title className="text-title font-semibold">
        {draft ? labels.draftTitle : labels.title}
      </Dialog.Title>
      <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={labels.close}>
        <X aria-hidden strokeWidth={1.75} />
      </Dialog.Close>
    </div>
  );

  if (step === "preview") {
    return (
      <>
        {header}
        <Dialog.Description className="-mt-2 text-sm text-ink-muted">
          {labels.previewNote}
        </Dialog.Description>
        <article className="rounded-container border border-line bg-surface p-4">
          <h3 className="text-lead font-semibold">{values.title.trim()}</h3>
          <p className="mt-2 text-base whitespace-pre-wrap">{values.body.trim()}</p>
          {values.validUntil ? (
            <p className="mt-3 text-caption text-ink-muted">
              {fill(labels.validUntilShown, {
                date: formatDate(locale, new Date(`${values.validUntil}T12:00:00Z`)),
              })}
            </p>
          ) : null}
        </article>
        {message ? <Alert tone="danger">{message}</Alert> : null}
        <div className={actionsClass}>
          <button type="button" className="btn btn-secondary" onClick={() => setStep("edit")}>
            {labels.back}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            aria-busy={pending || undefined}
            onClick={() => !pending && publish()}
          >
            {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
            {plural(locale, unitCount, labels.publish)}
          </button>
        </div>
      </>
    );
  }

  const describedBy = (name: string, hint?: string) =>
    [hint, fields[name] ? `announcement-${name}-error` : null].filter(Boolean).join(" ") ||
    undefined;
  return (
    <>
      {header}
      <form noValidate onSubmit={toPreview} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="announcement-title" className="field-label">
            {labels.titleField}
          </label>
          <input
            ref={firstRef}
            id="announcement-title"
            className="input"
            maxLength={SUBJECT_MAX}
            value={values.title}
            onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))}
            aria-invalid={fields.title ? true : undefined}
            aria-describedby={describedBy("title")}
          />
          {fields.title ? (
            <FieldError id="announcement-title-error">{fields.title}</FieldError>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="announcement-body" className="field-label">
            {labels.body}
          </label>
          <textarea
            id="announcement-body"
            className="input"
            rows={6}
            maxLength={BODY_MAX}
            value={values.body}
            onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))}
            aria-invalid={fields.body ? true : undefined}
            aria-describedby={describedBy("body")}
          />
          {fields.body ? <FieldError id="announcement-body-error">{fields.body}</FieldError> : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="announcement-validUntil" className="field-label">
            {labels.validUntil}
          </label>
          <p id="announcement-validUntil-hint" className="field-hint">
            {labels.validUntilHint}
          </p>
          <input
            id="announcement-validUntil"
            type="date"
            className="input w-auto"
            value={values.validUntil}
            onChange={(e) => setValues((v) => ({ ...v, validUntil: e.target.value }))}
            aria-invalid={fields.validUntil ? true : undefined}
            aria-describedby={describedBy("validUntil", "announcement-validUntil-hint")}
          />
          {fields.validUntil ? (
            <FieldError id="announcement-validUntil-error">{fields.validUntil}</FieldError>
          ) : null}
        </div>
        <div className={actionsClass}>
          <Dialog.Close className="btn btn-secondary">{labels.cancel}</Dialog.Close>
          <button type="submit" className="btn btn-primary">
            {labels.preview}
          </button>
        </div>
      </form>
    </>
  );
}

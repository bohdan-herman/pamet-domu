"use client";

import { Dialog } from "@base-ui/react/dialog";
import { LoaderCircle, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { usePressOnMount } from "@/components/ui/on-demand";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { FieldError } from "@/components/ui/text-field";
import { toast } from "@/components/ui/toaster";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";
import { BODY_MAX, REQUEST_CATEGORIES, SUBJECT_MAX, type RequestCategory } from "@/lib/inbox";
import { createRequestAction } from "../actions";
import { fill, type InboxLabels } from "../labels";
import type { NewRequestDialogProps } from "./new-request-dialog";

/**
 * [Nový požadavek] (04-screens § 11): subject, category (Dotaz, Oprava,
 * Stížnost, Jiné) and message; "Uvidí ho jen výbor." One key per opened
 * form, so a double press or a retry creates one request. On success the
 * new thread opens. Loaded on the first press, then pressed.
 */
export function NewRequestSheet({
  locale,
  buildingId,
  labels,
  primary = true,
}: NewRequestDialogProps) {
  const [open, setOpen] = useState(false);
  const trigger = usePressOnMount();
  const [session, setSession] = useState(0);
  const subject = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSession((s) => s + 1);
      }}
    >
      <Dialog.Trigger ref={trigger} className={`btn ${primary ? "btn-primary" : "btn-secondary"}`}>
        <Plus aria-hidden strokeWidth={1.75} />
        {labels.new.open}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} initialFocus={subject}>
          <RequestForm
            key={session}
            locale={locale}
            buildingId={buildingId}
            labels={labels}
            subjectRef={subject}
            onDone={() => setOpen(false)}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function RequestForm({
  locale,
  buildingId,
  labels,
  subjectRef,
  onDone,
}: {
  locale: Locale;
  buildingId: string;
  labels: InboxLabels;
  subjectRef: React.RefObject<HTMLInputElement | null>;
  onDone: () => void;
}) {
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState({ subject: "", category: "question", body: "" });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const spinner = useDelayedSpinner(pending);
  const [submitted, setSubmitted] = useState(false);
  usePageshowReset(() => setSubmitted(false));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (pending || submitted) return;
    setSubmitted(true);
    startTransition(async () => {
      const result = await createRequestAction(locale, {
        buildingId,
        subject: values.subject,
        category: values.category,
        body: values.body,
        idempotencyKey: key,
      });
      if (!result.ok) {
        setSubmitted(false);
        setFields(result.fields ?? {});
        setMessage(result.fields && Object.keys(result.fields).length > 0 ? null : result.message);
        const first = Object.keys(result.fields ?? {})[0];
        if (first) document.getElementById(`request-${first}`)?.focus();
        return;
      }
      toast(result.message);
      onDone();
      router.push(`/${locale}/b/${buildingId}/inbox/${result.requestId}?status=all`);
    });
  };

  const describedBy = (name: string, hint?: string) =>
    [hint, fields[name] ? `request-${name}-error` : null].filter(Boolean).join(" ") || undefined;

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <Dialog.Title className="text-title font-semibold">{labels.new.title}</Dialog.Title>
        <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={labels.new.close}>
          <X aria-hidden strokeWidth={1.75} />
        </Dialog.Close>
      </div>
      <Dialog.Description className="-mt-2 text-sm text-ink-muted">
        {labels.new.audience}
      </Dialog.Description>
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-subject" className="field-label">
            {labels.new.subject}
          </label>
          <input
            ref={subjectRef}
            id="request-subject"
            className="input"
            maxLength={SUBJECT_MAX}
            value={values.subject}
            onChange={(e) => setValues((v) => ({ ...v, subject: e.target.value }))}
            aria-invalid={fields.subject ? true : undefined}
            aria-describedby={describedBy("subject")}
          />
          {fields.subject ? (
            <FieldError id="request-subject-error">{fields.subject}</FieldError>
          ) : null}
        </div>
        <fieldset className="flex flex-col">
          <legend className="field-label mb-1.5">{labels.new.category}</legend>
          <div className="flex flex-wrap gap-x-5">
            {REQUEST_CATEGORIES.map((category: RequestCategory) => (
              <label
                key={category}
                className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-(--tap-min) pointer-coarse:text-base"
              >
                <input
                  type="radio"
                  name="category"
                  value={category}
                  checked={values.category === category}
                  onChange={() => setValues((v) => ({ ...v, category }))}
                />
                {labels.category[category]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-body" className="field-label">
            {labels.new.body}
          </label>
          <textarea
            id="request-body"
            className="input"
            maxLength={BODY_MAX}
            rows={6}
            value={values.body}
            onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))}
            aria-invalid={fields.body ? true : undefined}
            aria-describedby={describedBy("body", "request-body-count")}
          />
          <p id="request-body-count" className="field-hint text-right tabular-nums">
            {/* Only near the limit (design review M8, p-2). */}
            {values.body.length >= BODY_MAX * 0.9
              ? fill(labels.new.counter, { count: values.body.length, max: BODY_MAX })
              : null}
          </p>
          {fields.body ? <FieldError id="request-body-error">{fields.body}</FieldError> : null}
        </div>
        {message ? <Alert tone="danger">{message}</Alert> : null}
        <div className={actionsClass}>
          <Dialog.Close className="btn btn-secondary">{labels.new.cancel}</Dialog.Close>
          <button type="submit" className="btn btn-primary" aria-busy={pending || undefined}>
            {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
            {labels.new.submit}
          </button>
        </div>
      </form>
    </>
  );
}

"use client";

import { Dialog } from "@base-ui/react/dialog";
import { LoaderCircle, X } from "lucide-react";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Alert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { FieldError } from "@/components/ui/text-field";
import { toast } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { conversationTitle } from "@/lib/ask";
import { BODY_MAX, SUBJECT_MAX } from "@/lib/inbox";
import { askBoard } from "../actions";
import type { AskLabels } from "../labels";

export interface Escalation {
  questionId: string;
  question: string;
  /** One key per question: a double tap or a retry creates one request. */
  idempotencyKey: string;
}

/**
 * "Zeptat se výboru" (04-screens § 13): a sheet prefilled with the
 * question as the subject (editable), category Dotaz, the question plus
 * "(Odesláno z Paměti domu; …)" as the message, and an unticked "Přiložit
 * odkaz na odpověď Paměti domu" (the link opens only for the asker).
 */
export function EscalationDialog({
  locale,
  buildingId,
  escalation,
  labels,
  onClose,
  onSent,
}: {
  locale: Locale;
  buildingId: string;
  escalation: Escalation | null;
  labels: AskLabels;
  onClose: () => void;
  onSent: (questionId: string, sent: { requestId: string; at: string }) => void;
}) {
  const subject = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root open={escalation !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} initialFocus={subject}>
          {escalation ? (
            <EscalationForm
              key={escalation.questionId}
              locale={locale}
              buildingId={buildingId}
              escalation={escalation}
              labels={labels}
              subjectRef={subject}
              onSent={(sent) => {
                onSent(escalation.questionId, sent);
                onClose();
              }}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function EscalationForm({
  locale,
  buildingId,
  escalation,
  labels,
  subjectRef,
  onSent,
}: {
  locale: Locale;
  buildingId: string;
  escalation: Escalation;
  labels: AskLabels;
  subjectRef: React.RefObject<HTMLInputElement | null>;
  onSent: (sent: { requestId: string; at: string }) => void;
}) {
  const l = labels.escalate;
  const [subject, setSubject] = useState(() => conversationTitle(escalation.question));
  const [body, setBody] = useState(() => `${escalation.question}\n\n${l.note}`);
  const [answerLink, setAnswerLink] = useState(false);
  const [fields, setFields] = useState<{ subject?: string; body?: string }>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const spinner = useDelayedSpinner(pending);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const errors = {
      subject: subject.trim().length < 3 ? l.subjectError : undefined,
      body: body.trim() === "" ? l.messageError : undefined,
    };
    setFields(errors);
    if (errors.subject) return subjectRef.current?.focus();
    if (errors.body) return document.getElementById("escalate-body")?.focus();
    startTransition(async () => {
      const result = await askBoard(locale, {
        buildingId,
        questionId: escalation.questionId,
        subject,
        body,
        answerLink,
        idempotencyKey: escalation.idempotencyKey,
      });
      if (!result.ok) return setMessage(result.message);
      toast(result.message);
      onSent({ requestId: result.requestId, at: result.sentAt });
    });
  };

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <Dialog.Title className="text-title font-semibold">{l.title}</Dialog.Title>
        <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={l.close}>
          <X aria-hidden strokeWidth={1.75} />
        </Dialog.Close>
      </div>
      <Dialog.Description className="-mt-2 text-sm text-ink-muted">{l.audience}</Dialog.Description>
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="escalate-subject" className="field-label">
            {l.subject}
          </label>
          <input
            ref={subjectRef}
            id="escalate-subject"
            className="input"
            maxLength={SUBJECT_MAX}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            aria-invalid={fields.subject ? true : undefined}
            aria-describedby={fields.subject ? "escalate-subject-error" : undefined}
          />
          {fields.subject ? (
            <FieldError id="escalate-subject-error">{fields.subject}</FieldError>
          ) : null}
        </div>
        <p className="text-sm text-ink-muted">{l.category}</p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="escalate-body" className="field-label">
            {l.message}
          </label>
          <textarea
            id="escalate-body"
            className="input"
            rows={6}
            maxLength={BODY_MAX}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-invalid={fields.body ? true : undefined}
            aria-describedby={fields.body ? "escalate-body-error" : undefined}
          />
          {fields.body ? <FieldError id="escalate-body-error">{fields.body}</FieldError> : null}
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={answerLink}
            onChange={(e) => setAnswerLink(e.target.checked)}
            aria-describedby="escalate-attach-hint"
          />
          <span>
            {l.attach}
            <span id="escalate-attach-hint" className="block text-caption text-ink-muted">
              {l.attachHint}
            </span>
          </span>
        </label>
        {message ? <Alert tone="danger">{message}</Alert> : null}
        <div className={actionsClass}>
          <Dialog.Close className="btn btn-secondary">{l.cancel}</Dialog.Close>
          <button type="submit" className="btn btn-primary" aria-busy={pending || undefined}>
            {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
            {l.submit}
          </button>
        </div>
      </form>
    </>
  );
}

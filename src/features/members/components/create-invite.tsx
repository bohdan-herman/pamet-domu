"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Copy, Printer, Share, X } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { FormAlert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { SubmitButton } from "@/components/ui/submit-button";
import { FieldError, TextField } from "@/components/ui/text-field";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import type { Locale } from "@/i18n/routing";
import { IDLE } from "@/lib/form-state";
import type { QrPath } from "@/lib/qr";
import { typeset } from "@/lib/typeset";
import { createInviteAction, type CreatedInvite } from "../actions";

export interface CreateInviteLabels {
  create: string;
  createTitle: string;
  unit: string;
  unitNone: string;
  unitChoose: string;
  role: string;
  roleOwner: string;
  roleBoard: string;
  days: string;
  daysHint: string;
  uses: string;
  usesHint: string;
  submit: string;
  close: string;
  cancel: string;
  done: string;
  another: string;
  code: string;
  link: string;
  copy: string;
  copied: string;
  share: string;
  print: string;
  codeOnce: ReactNode;
  qrAlt: string;
  printEyebrow: string;
  printUnit: string; // contains {unit}
  printValid: string; // contains {date}
  printSteps: [string, string, string];
}

type Props = {
  locale: string;
  buildingId: string;
  units: { id: string; label: string }[];
  labels: CreateInviteLabels;
};

const fill = (template: string, value: string, key: string) => template.replace(`{${key}}`, value);

/**
 * "Vytvořit pozvánku" (04-screens § 14): role, unit, expiry, uses → the code
 * shown once, its QR (rendered on the server as one SVG path), the link,
 * copy or share, and an A5 print sheet. Closing the sheet forgets the code.
 */
export function CreateInvite(props: Props) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0); // a fresh form each time
  const firstField = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSession((s) => s + 1);
      }}
    >
      <Dialog.Trigger className="btn btn-primary">{props.labels.create}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} initialFocus={firstField}>
          <InviteSheet
            key={session}
            {...props}
            firstField={firstField}
            onAnother={() => setSession((s) => s + 1)}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function InviteSheet({
  locale,
  buildingId,
  units,
  labels,
  firstField,
  onAnother,
}: Props & { firstField: RefObject<HTMLInputElement | null>; onAnother: () => void }) {
  const [state, action] = useActionState(createInviteAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  const kept = (field: string, fallback: string) =>
    state.status === "error" ? (state.values?.[field] ?? fallback) : fallback;
  const error = (field: string) => (state.status === "error" ? state.fields?.[field] : undefined);
  const [role, setRole] = useState(kept("role", "owner"));
  // "Vytvořit další" replaces the result with a new form: focus its first
  // field (the dialog's initialFocus covers only the first opening).
  useEffect(() => {
    if (document.activeElement === document.body) firstField.current?.focus();
  }, [firstField]);

  const header = (title: string) => (
    <div className="flex items-start justify-between gap-4">
      <Dialog.Title className="text-title font-semibold">{title}</Dialog.Title>
      <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={labels.close}>
        <X aria-hidden strokeWidth={1.75} />
      </Dialog.Close>
    </div>
  );

  if (state.status === "success") {
    return (
      <InviteResult
        locale={locale === "en" ? "en" : "cs"}
        invite={state}
        labels={labels}
        header={header}
        onAnother={onAnother}
      />
    );
  }

  const unitError = error("unitId");
  return (
    <>
      {header(labels.createTitle)}
      <form ref={form} action={action} noValidate className="flex flex-col gap-5">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="buildingId" value={buildingId} />
        <fieldset className="flex flex-col">
          <legend className="field-label mb-1.5">{labels.role}</legend>
          {(["owner", "board"] as const).map((value, index) => (
            <label
              key={value}
              className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-(--tap-min) pointer-coarse:text-base"
            >
              <input
                ref={index === 0 ? firstField : undefined}
                type="radio"
                name="role"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="size-4.5 accent-accent"
              />
              {value === "owner" ? labels.roleOwner : labels.roleBoard}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="field-unitId" className="field-label">
            {labels.unit}
          </label>
          <select
            id="field-unitId"
            name="unitId"
            className="input"
            required={role === "owner"}
            defaultValue={kept("unitId", "")}
            aria-invalid={unitError ? true : undefined}
            aria-describedby={unitError ? "field-unitId-error" : undefined}
          >
            <option value="">{role === "owner" ? labels.unitChoose : labels.unitNone}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
          {unitError ? <FieldError id="field-unitId-error">{unitError}</FieldError> : null}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            name="expiresInDays"
            label={labels.days}
            hint={labels.daysHint}
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            required
            defaultValue={kept("expiresInDays", "14")}
            error={error("expiresInDays")}
          />
          <TextField
            name="maxUses"
            label={labels.uses}
            hint={labels.usesHint}
            type="number"
            inputMode="numeric"
            min={1}
            max={5}
            required
            defaultValue={kept("maxUses", "1")}
            error={error("maxUses")}
          />
        </div>
        <FormAlert state={state} locale={locale} />
        <div className={actionsClass}>
          <Dialog.Close className="btn btn-secondary">{labels.cancel}</Dialog.Close>
          <SubmitButton>{labels.submit}</SubmitButton>
        </div>
      </form>
    </>
  );
}

function QrCode({ qr, label, className }: { qr: QrPath; label: string; className: string }) {
  return (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className={`${className} bg-paper`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <path d={qr.d} className="fill-paper-ink" />
    </svg>
  );
}

/** The code, its QR and link; what to do with it (design review M1, m-14, M-6). */
function InviteResult({
  locale,
  invite,
  labels,
  header,
  onAnother,
}: {
  locale: Locale;
  invite: CreatedInvite;
  labels: CreateInviteLabels;
  header: (title: string) => ReactNode;
  onAnother: () => void;
}) {
  const { code, link, qr, print } = invite;
  const [copied, setCopied] = useState(false);
  // On touch devices the system share sheet passes the link on; copy elsewhere.
  const share =
    typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;
  const shown = link.replace(/^https?:\/\//, "");
  const hash = shown.lastIndexOf("#") + 1;

  return (
    <>
      {header(invite.message)}
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <QrCode qr={qr} label={labels.qrAlt} className="size-50 shrink-0" />
        <dl className="flex min-w-0 flex-col gap-3">
          <div>
            <dt className="field-label">{labels.code}</dt>
            <dd
              className="text-title font-semibold tracking-[0.08em] whitespace-nowrap tabular-nums"
              data-testid="invite-code"
            >
              {code}
            </dd>
          </div>
          <div>
            <dt className="field-label">{labels.link}</dt>
            <dd
              className="font-mono text-caption break-words text-ink-muted"
              data-testid="invite-link"
            >
              {shown.slice(0, hash)}
              <wbr />
              <span className="whitespace-nowrap">{shown.slice(hash)}</span>
            </dd>
          </div>
        </dl>
      </div>
      <p className="text-sm text-ink-muted">{labels.codeOnce}</p>
      <p role="status" className="sr-only">
        {copied ? labels.copied : ""}
      </p>
      <div className="flex flex-wrap gap-3">
        {share ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void navigator.share({ url: link }).catch(() => undefined)}
          >
            <Share aria-hidden strokeWidth={1.75} />
            {labels.share}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
          >
            <Copy aria-hidden strokeWidth={1.75} />
            {copied ? labels.copied : labels.copy}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary max-lg:hidden"
          onClick={() => window.print()}
        >
          <Printer aria-hidden strokeWidth={1.75} />
          {labels.print}
        </button>
      </div>
      <div className={actionsClass}>
        <button type="button" className="btn btn-secondary" onClick={onAnother}>
          {labels.another}
        </button>
        <Dialog.Close className="btn btn-primary">{labels.done}</Dialog.Close>
      </div>

      {/* A5 print sheet, outside the dialog so it starts at the top of the page. */}
      {createPortal(
        <div data-print-sheet className="hidden bg-paper text-paper-ink print:block">
          <p className="font-serif text-lead font-semibold">Paměť domu</p>
          <p className="mt-6 text-sm">{labels.printEyebrow}</p>
          <h2 className="text-page font-semibold text-balance">
            {typeset(locale, print.building)}
          </h2>
          {print.unit ? (
            <p className="mt-1 text-title">{fill(labels.printUnit, print.unit, "unit")}</p>
          ) : null}
          <p className="mt-1">{fill(labels.printValid, print.validUntil, "date")}</p>
          <QrCode qr={qr} label={labels.qrAlt} className="mt-6 size-56" />
          <p className="mt-4 text-title font-semibold tracking-[0.08em] whitespace-nowrap tabular-nums">
            {code}
          </p>
          <ol className="mt-6 list-decimal pl-5">
            {labels.printSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>,
        document.body,
      )}
    </>
  );
}

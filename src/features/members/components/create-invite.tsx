"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Copy, Printer, X } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { backdropClass, popupClass } from "@/components/ui/overlay";
import { SubmitButton } from "@/components/ui/submit-button";
import { IDLE } from "@/lib/form-state";
import { createInviteAction } from "../actions";

export interface CreateInviteLabels {
  create: string;
  createTitle: string;
  unit: string;
  unitNone: string;
  role: string;
  roleOwner: string;
  roleBoard: string;
  days: string;
  daysHint: string;
  uses: string;
  usesHint: string;
  submit: string;
  close: string;
  code: string;
  link: string;
  copy: string;
  copied: string;
  print: string;
  codeOnce: ReactNode;
  qrAlt: string;
  printFor: string; // contains {building}
  printUnit: string; // contains {unit}
  printValid: string; // contains {date}
  printSteps: [string, string, string];
}

const fill = (template: string, value: string, key: string) => template.replace(`{${key}}`, value);

/**
 * "Vytvořit pozvánku" (04-screens § 14): unit, role, expiry, uses → the code
 * shown once, its QR (rendered on the server as one SVG path), the link,
 * copy and an A5 print sheet. Closing the sheet forgets the code.
 */
export function CreateInvite({
  locale,
  buildingId,
  units,
  labels,
}: {
  locale: string;
  buildingId: string;
  units: { id: string; label: string }[];
  labels: CreateInviteLabels;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0); // a fresh form each time the sheet opens
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSession((s) => s + 1);
      }}
    >
      <Dialog.Trigger className="btn btn-primary">{labels.create}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass}>
          <InviteSheet
            key={session}
            locale={locale}
            buildingId={buildingId}
            units={units}
            labels={labels}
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
}: Omit<Parameters<typeof CreateInvite>[0], never>) {
  const [state, action] = useActionState(createInviteAction, IDLE);
  const [copied, setCopied] = useState(false);
  const kept = (field: string, fallback: string) =>
    state.status === "error" ? (state.values?.[field] ?? fallback) : fallback;

  const header = (title: string) => (
    <div className="flex items-start justify-between gap-4">
      <Dialog.Title className="text-title font-semibold">{title}</Dialog.Title>
      <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={labels.close}>
        <X aria-hidden strokeWidth={1.75} />
      </Dialog.Close>
    </div>
  );

  if (state.status === "success") {
    const { code, link, qr, print } = state;
    const qrSvg = (size: string) => (
      <svg
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        className={`${size} bg-paper`}
        role="img"
        aria-label={labels.qrAlt}
        shapeRendering="crispEdges"
      >
        <path d={qr.d} className="fill-paper-ink" />
      </svg>
    );
    return (
      <>
        {header(state.message)}
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          {qrSvg("size-50 shrink-0")}
          <dl className="flex min-w-0 flex-col gap-3">
            <div>
              <dt className="field-label">{labels.code}</dt>
              <dd
                className="text-title font-semibold tracking-[0.08em] tabular-nums"
                data-testid="invite-code"
              >
                {code}
              </dd>
            </div>
            <div>
              <dt className="field-label">{labels.link}</dt>
              <dd className="font-mono text-caption break-all text-ink-muted">{link}</dd>
            </div>
          </dl>
        </div>
        <p className="text-sm text-ink-muted">{labels.codeOnce}</p>
        <p role="status" className="sr-only">
          {copied ? labels.copied : ""}
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
          >
            <Copy aria-hidden strokeWidth={1.75} />
            {copied ? labels.copied : labels.copy}
          </button>
          <button
            type="button"
            className="btn btn-secondary max-lg:hidden"
            onClick={() => window.print()}
          >
            <Printer aria-hidden strokeWidth={1.75} />
            {labels.print}
          </button>
        </div>

        {/* A5 print sheet: QR, building, unit, expiry and three steps. */}
        <div data-print-sheet hidden className="bg-paper p-8 text-paper-ink">
          <p className="font-serif text-lead font-semibold">Paměť domu</p>
          <h2 className="mt-6 text-page font-semibold">
            {fill(labels.printFor, print.building, "building")}
          </h2>
          {print.unit ? (
            <p className="mt-1 text-title">{fill(labels.printUnit, print.unit, "unit")}</p>
          ) : null}
          <p className="mt-1">{fill(labels.printValid, print.validUntil, "date")}</p>
          <div className="mt-6">{qrSvg("size-64")}</div>
          <p className="mt-4 text-title font-semibold tracking-[0.08em] tabular-nums">{code}</p>
          <ol className="mt-6 list-decimal pl-5">
            {labels.printSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </>
    );
  }

  return (
    <>
      {header(labels.createTitle)}
      <form action={action} noValidate className="flex flex-col gap-5">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="buildingId" value={buildingId} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="field-unitId" className="field-label">
            {labels.unit}
          </label>
          <select
            id="field-unitId"
            name="unitId"
            className="input"
            defaultValue={kept("unitId", "")}
          >
            <option value="">{labels.unitNone}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="field-label mb-1.5">{labels.role}</legend>
          {(["owner", "board"] as const).map((role) => (
            <label
              key={role}
              className="flex min-h-(--tap-min) items-center gap-2 text-sm pointer-coarse:text-base"
            >
              <input
                type="radio"
                name="role"
                value={role}
                defaultChecked={kept("role", "owner") === role}
                className="size-4.5 accent-accent"
              />
              {role === "owner" ? labels.roleOwner : labels.roleBoard}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <NumberField
            name="expiresInDays"
            label={labels.days}
            hint={labels.daysHint}
            min={1}
            max={30}
            defaultValue={kept("expiresInDays", "14")}
          />
          <NumberField
            name="maxUses"
            label={labels.uses}
            hint={labels.usesHint}
            min={1}
            max={5}
            defaultValue={kept("maxUses", "1")}
          />
        </div>
        <FormAlert state={state} locale={locale} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close className="btn btn-secondary">{labels.close}</Dialog.Close>
          <SubmitButton>{labels.submit}</SubmitButton>
        </div>
      </form>
    </>
  );
}

function NumberField(props: {
  name: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  defaultValue: string;
}) {
  const id = `field-${props.name}`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="field-label">
        {props.label}
      </label>
      <input
        id={id}
        name={props.name}
        type="number"
        inputMode="numeric"
        min={props.min}
        max={props.max}
        required
        defaultValue={props.defaultValue}
        aria-describedby={`${id}-hint`}
        className="input"
      />
      <p id={`${id}-hint`} className="field-hint">
        {props.hint}
      </p>
    </div>
  );
}

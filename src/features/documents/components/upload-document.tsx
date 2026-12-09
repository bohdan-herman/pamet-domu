"use client";

import { Dialog } from "@base-ui/react/dialog";
import { FileText, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";
import { Alert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { toast } from "@/components/ui/toaster";
import { FieldError } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import type { Visibility } from "@/lib/documents";
import { isPdfHeader, PDF_CONTENT_TYPE, PDF_MAX_BYTES } from "@/lib/pdf-file";
import { confirmUploadAction, createUploadAction } from "../actions";

export interface UploadLabels {
  trigger: string;
  title: string;
  zone: string;
  dropHere: string;
  limits: string;
  notPdf: string;
  tooLarge: string; // "{size}"
  fileRequired: string;
  audience: string;
  visBoard: string;
  visBoardHint: string;
  visOwners: string;
  visOwnersHint: string;
  visUnit: string;
  visUnitHint: string;
  unit: string;
  unitChoose: string;
  visibilityRequired: string;
  unitRequired: string;
  publishLater: string;
  submit: string;
  cancel: string;
  close: string;
  preparing: string;
  progress: string; // "{loaded} z {total} MB"
  progressLabel: string;
  open: string;
  interrupted: string;
  retry: string;
  done: string;
}

type Phase = "idle" | "preparing" | "uploading" | "confirming";
type Problem = { message: string; href?: string; retry?: boolean };

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUT with progress (fetch has no upload progress); rejects on network errors. */
function put(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (loaded: number) => void,
  holder: { current: XMLHttpRequest | null },
): Promise<"done" | "aborted"> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    holder.current = request;
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve("done")
        : reject(new Error(`Upload failed with ${request.status}`));
    request.onerror = () => reject(new Error("Network error"));
    request.onabort = () => resolve("aborted");
    request.send(file);
  });
}

/**
 * Upload (04-screens § 7, C§21): file → "Kdo dokument uvidí?" (required, no
 * default) → unit when "Jen jedna jednotka" → "Nahrát a zpracovat". The
 * upload state lives here, outside the sheet, so closing the sheet keeps
 * the upload going. The server re-checks everything the browser checks.
 */
export function UploadDocument({
  locale,
  buildingId,
  units,
  labels,
  variant = "primary",
}: {
  locale: Locale;
  buildingId: string;
  units: { id: string; label: string }[];
  labels: UploadLabels;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [visibility, setVisibility] = useState<Visibility | null>(null);
  const [unitId, setUnitId] = useState("");
  const [errors, setErrors] = useState<{ file?: string; visibility?: string; unitId?: string }>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [loaded, setLoaded] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const request = useRef<XMLHttpRequest | null>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const audience = useRef<HTMLFieldSetElement>(null);
  const busy = phase !== "idle";

  const mb = (bytes: number) =>
    new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(bytes / (1024 * 1024));

  const choose = async (chosen: File | undefined) => {
    setProblem(null);
    if (!chosen) return;
    const head = new Uint8Array(await chosen.slice(0, 8).arrayBuffer());
    if (!isPdfHeader(head)) {
      setFile(null);
      return setErrors((e) => ({ ...e, file: labels.notPdf }));
    }
    if (chosen.size > PDF_MAX_BYTES) {
      setFile(null);
      return setErrors((e) => ({ ...e, file: fill(labels.tooLarge, { size: mb(chosen.size) }) }));
    }
    setFile(chosen);
    setErrors((e) => ({ ...e, file: undefined }));
  };

  const reset = () => {
    setFile(null);
    setVisibility(null);
    setUnitId("");
    setErrors({});
    setProblem(null);
    setPhase("idle");
    setLoaded(0);
  };

  const submit = async () => {
    const found = {
      file: file ? undefined : labels.fileRequired,
      visibility: visibility ? undefined : labels.visibilityRequired,
      unitId: visibility === "unit" && !unitId ? labels.unitRequired : undefined,
    };
    setErrors(found);
    if (!file || !visibility || found.unitId) {
      if (found.file) picker.current?.focus();
      else audience.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }

    setProblem(null);
    setPhase("preparing");
    try {
      const ticket = await createUploadAction(
        {
          buildingId,
          fileName: file.name,
          contentType: PDF_CONTENT_TYPE,
          sizeBytes: file.size,
          sha256: await sha256Hex(file),
          visibility,
          unitId: visibility === "unit" ? unitId : undefined,
        },
        locale,
      );
      if (!ticket.ok) {
        setPhase("idle");
        return setProblem({ message: ticket.message, href: ticket.existing?.href });
      }

      setPhase("uploading");
      setLoaded(0);
      const sent = await put(ticket.url, ticket.headers, file, setLoaded, request);
      if (sent === "aborted") return setPhase("idle");

      setPhase("confirming");
      const confirmed = await confirmUploadAction(
        { buildingId, documentId: ticket.documentId },
        locale,
      );
      if (!confirmed.ok) {
        setPhase("idle");
        return setProblem({ message: confirmed.message, retry: true });
      }
      toast(confirmed.message);
      reset();
      setOpen(false);
      router.refresh();
    } catch {
      setPhase("idle");
      setProblem({ message: labels.interrupted, retry: true });
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!busy) void choose(event.dataTransfer.files[0]);
  };

  const options: { value: Visibility; label: string; hint: string }[] = [
    { value: "board", label: labels.visBoard, hint: labels.visBoardHint },
    { value: "owners", label: labels.visOwners, hint: labels.visOwnersHint },
    { value: "unit", label: labels.visUnit, hint: labels.visUnitHint },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={`btn btn-${variant}`}>
        <Upload aria-hidden strokeWidth={1.75} />
        {labels.trigger}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass}>
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-title font-semibold">{labels.title}</Dialog.Title>
            <Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-2" aria-label={labels.close}>
              <X aria-hidden strokeWidth={1.75} />
            </Dialog.Close>
          </div>

          <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) void submit();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !busy) void submit();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <button
                ref={picker}
                type="button"
                className="dropzone"
                data-dragging={dragging || undefined}
                disabled={busy}
                aria-describedby={errors.file ? "upload-file-error" : "upload-limits"}
                onClick={() => fileInput.current?.click()}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                <Upload aria-hidden className="size-5 text-ink-muted" strokeWidth={1.75} />
                <span className="font-medium">{dragging ? labels.dropHere : labels.zone}</span>
                <span id="upload-limits" className="text-caption text-ink-muted">
                  {labels.limits}
                </span>
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(event) => {
                  void choose(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              {file ? (
                <p className="flex items-center gap-2 text-sm">
                  <FileText
                    aria-hidden
                    className="size-4 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 truncate">{file.name}</span>
                  <span className="shrink-0 text-caption text-ink-muted">{mb(file.size)} MB</span>
                </p>
              ) : null}
              {errors.file ? <FieldError id="upload-file-error">{errors.file}</FieldError> : null}
            </div>

            <fieldset
              ref={audience}
              className="flex flex-col gap-2"
              aria-describedby={errors.visibility ? "upload-visibility-error" : undefined}
            >
              <legend className="field-label mb-1.5">{labels.audience}</legend>
              {options.map((option) => (
                <label key={option.value} className="radio-card">
                  <input
                    type="radio"
                    name="visibility"
                    value={option.value}
                    checked={visibility === option.value}
                    disabled={busy}
                    onChange={() => setVisibility(option.value)}
                    className="mt-0.5 size-4.5 shrink-0 accent-accent"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">{option.label}</span>
                    <span className="text-caption text-ink-muted">{option.hint}</span>
                  </span>
                </label>
              ))}
              {errors.visibility ? (
                <FieldError id="upload-visibility-error">{errors.visibility}</FieldError>
              ) : null}
            </fieldset>

            {visibility === "unit" ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-unit" className="field-label">
                  {labels.unit}
                </label>
                <select
                  id="upload-unit"
                  className="input"
                  value={unitId}
                  disabled={busy}
                  onChange={(event) => setUnitId(event.target.value)}
                  aria-invalid={errors.unitId ? true : undefined}
                  aria-describedby={errors.unitId ? "upload-unit-error" : undefined}
                >
                  <option value="">{labels.unitChoose}</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.label}
                    </option>
                  ))}
                </select>
                {errors.unitId ? (
                  <FieldError id="upload-unit-error">{errors.unitId}</FieldError>
                ) : null}
              </div>
            ) : null}

            <p className="text-caption text-ink-muted">{labels.publishLater}</p>

            {phase === "uploading" || phase === "confirming" ? (
              <div className="flex flex-col gap-1">
                <div
                  role="progressbar"
                  aria-label={labels.progressLabel}
                  aria-valuemin={0}
                  aria-valuemax={file?.size ?? 0}
                  aria-valuenow={loaded}
                  aria-valuetext={fill(labels.progress, {
                    loaded: mb(loaded),
                    total: mb(file?.size ?? 0),
                  })}
                  className="progress"
                >
                  <span style={{ width: `${file?.size ? (loaded / file.size) * 100 : 0}%` }} />
                </div>
                <span className="text-caption text-ink-muted">
                  {fill(labels.progress, { loaded: mb(loaded), total: mb(file?.size ?? 0) })}
                </span>
              </div>
            ) : phase === "preparing" ? (
              <p role="status" className="text-caption text-ink-muted">
                {labels.preparing}
              </p>
            ) : null}

            {problem ? (
              <Alert tone="danger">
                {problem.message}{" "}
                {problem.href ? (
                  <Link href={problem.href} className="font-medium underline">
                    {labels.open}
                  </Link>
                ) : null}
              </Alert>
            ) : null}

            <div className={actionsClass}>
              {phase === "uploading" ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => request.current?.abort()}
                >
                  {labels.cancel}
                </button>
              ) : (
                <Dialog.Close className="btn btn-secondary">{labels.cancel}</Dialog.Close>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                aria-busy={busy || undefined}
                aria-disabled={problem?.href ? true : undefined}
                disabled={Boolean(problem?.href)}
              >
                {problem?.retry ? labels.retry : labels.submit}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

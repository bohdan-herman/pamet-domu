"use server";

import { getFormatter, getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import type { FormState } from "@/lib/form-state";
import { isPdfHeader, PDF_CONTENT_TYPE, PDF_MAX_BYTES, titleFromFileName } from "@/lib/pdf-file";
import { AccessError, requireBoard, requireMember } from "@/server/auth/guards";
import {
  createUpload,
  decodeCursor,
  getPendingUpload,
  listDocuments,
  markUploaded,
  rejectUpload,
  retryDocument,
  setPublished,
  setVisibility,
} from "@/server/dal/documents";
import { getEnv, r2Signing } from "@/server/platform/env";
import { createLogger } from "@/server/platform/logger";
import { withinLimit } from "@/server/platform/ratelimit";
import { inspectObject, presignPut } from "@/server/storage/r2";
import { asLocale, failure, guarded, localeOf } from "@/features/shared/action";
import { driveFilters } from "./filters";
import { driveRows, type DriveRow } from "./rows";
import {
  CreateUploadInput,
  DocumentRef,
  LoadMoreInput,
  SetPublishedInput,
  SetVisibilityInput,
} from "./schemas";

const drivePath = (locale: string, buildingId: string) => `/${locale}/b/${buildingId}/documents`;

/** Outcome of a typed (non-form) upload action, with a localised message. */
export type UploadError = {
  ok: false;
  code: "invalid" | "rate_limited" | "duplicate" | "unavailable" | "not_found" | "internal";
  message: string;
  /** A duplicate: the live copy already in the building (C§21). */
  existing?: { href: string };
};

export type UploadTicket =
  { ok: true; documentId: string; url: string; headers: Record<string, string> } | UploadError;

async function uploadError(
  locale: Locale,
  code: UploadError["code"],
  values: Record<string, string> = {},
): Promise<UploadError> {
  const t = await getTranslations({ locale, namespace: "Upload" });
  const errors = await getTranslations({ locale, namespace: "Errors" });
  const message =
    code === "invalid"
      ? errors("invalid")
      : code === "not_found"
        ? errors("notFound")
        : code === "internal"
          ? errors("internal")
          : t(
              code === "duplicate"
                ? "duplicate"
                : code === "rate_limited"
                  ? "rateLimited"
                  : "unavailable",
              values,
            );
  return { ok: false, code, message };
}

/** Access errors and surprises as an UploadError (the typed twin of `guarded`). */
async function uploadGuarded<T>(locale: Locale, body: () => Promise<T>): Promise<T | UploadError> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof AccessError) return uploadError(locale, "not_found");
    createLogger().error("action.failed", { error });
    return uploadError(locale, "internal");
  }
}

/**
 * Step 1 of an upload (architecture § 7.1): the board declares the file,
 * the row is created under RLS, and the browser gets where to PUT it — a
 * presigned R2 URL for one key and one content type, valid ten minutes, or
 * the Worker's upload route where there is no S3 endpoint (local).
 */
export async function createUploadAction(raw: unknown, rawLocale: unknown): Promise<UploadTicket> {
  const locale = asLocale(rawLocale);
  const input = CreateUploadInput.safeParse(raw);
  if (!input.success) return uploadError(locale, "invalid");
  return uploadGuarded(locale, async () => {
    const env = getEnv();
    const board = await requireBoard(input.data.buildingId);
    if (!(await withinLimit(env.RL_UPLOAD, `upload:${board.userId}`))) {
      return uploadError(locale, "rate_limited");
    }
    const signing = r2Signing(env);
    if (env.R2_UPLOAD_MODE === "presigned" && !signing) return uploadError(locale, "unavailable");

    const created = await createUpload(board, {
      title: titleFromFileName(input.data.fileName),
      sizeBytes: input.data.sizeBytes,
      sha256: input.data.sha256,
      visibility: input.data.visibility,
      unitId: input.data.unitId,
    });
    if (!created.ok) {
      if (created.code === "unit_not_found") return uploadError(locale, "invalid");
      const format = await getFormatter({ locale });
      const error = await uploadError(locale, "duplicate", {
        title: created.existing.title,
        date: format.dateTime(new Date(created.existing.createdAt), {
          dateStyle: "medium",
          timeZone: "Europe/Prague",
        }),
      });
      return {
        ...error,
        existing: { href: `${drivePath(locale, board.buildingId)}/${created.existing.id}` },
      };
    }

    const headers = { "content-type": PDF_CONTENT_TYPE };
    const url =
      env.R2_UPLOAD_MODE === "presigned" && signing
        ? await presignPut(signing, created.fileKey)
        : `/api/b/${board.buildingId}/documents/${created.documentId}/upload`;
    return { ok: true as const, documentId: created.documentId, url, headers };
  });
}

export type ConfirmResult = { ok: true; message: string } | UploadError;

/**
 * Step 2: the server checks what actually arrived (size, `%PDF-`), marks the
 * document uploaded and queues the first ingestion step (M2.2). The SHA-256
 * is recomputed by the consumer, which reads the whole file anyway.
 */
export async function confirmUploadAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ConfirmResult> {
  const locale = asLocale(rawLocale);
  const input = DocumentRef.safeParse(raw);
  if (!input.success) return uploadError(locale, "invalid");
  return uploadGuarded(locale, async () => {
    const env = getEnv();
    const board = await requireBoard(input.data.buildingId);
    const { documentId } = input.data;
    const pending = await getPendingUpload(board, documentId);
    if (!pending) return uploadError(locale, "not_found");

    const t = await getTranslations({ locale, namespace: "Upload" });
    const object = await inspectObject(env.DOCS_BUCKET, pending.fileKey);
    if (!object) {
      await rejectUpload(board, documentId, "file_missing");
      return { ok: false as const, code: "invalid" as const, message: t("interrupted") };
    }
    // A rejected object is deleted at once: a presigned PUT carries no
    // length limit, so it must not stay in the bucket (security review L1).
    if (object.size !== pending.sizeBytes || object.size > PDF_MAX_BYTES) {
      await rejectUpload(board, documentId, "size_mismatch");
      await env.DOCS_BUCKET.delete(pending.fileKey);
      return { ok: false as const, code: "invalid" as const, message: t("interrupted") };
    }
    if (!isPdfHeader(object.head)) {
      await rejectUpload(board, documentId, "not_pdf");
      await env.DOCS_BUCKET.delete(pending.fileKey);
      return { ok: false as const, code: "invalid" as const, message: t("notPdf") };
    }

    const runId = crypto.randomUUID();
    if (!(await markUploaded(board, documentId, runId))) return uploadError(locale, "not_found");
    try {
      await env.INGEST_QUEUE.send({
        v: 1,
        kind: "ingest",
        requestId: crypto.randomUUID(),
        documentId,
        buildingId: board.buildingId,
        actorUserId: board.userId,
        contentVersion: 1,
        step: "text",
        runId,
      });
    } catch (error) {
      // The step is stored as pending; the reclaim job re-sends it (ADR 0011).
      createLogger().error("ingest.enqueue.failed", { error, documentId });
    }
    revalidatePath(drivePath(locale, board.buildingId));
    return { ok: true as const, message: t("done") };
  });
}

// ─── Board row and detail actions (forms) ──────────────────────────────────

export async function setVisibilityAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = SetVisibilityInput.safeParse({
    ...Object.fromEntries(formData),
    unitId: formData.get("unitId") || undefined,
  });
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Upload" });
    return failure(locale, "invalid", { fields: { visibility: t("visibilityRequired") } });
  }
  return guarded(locale, async () => {
    const { buildingId, documentId, visibility, unitId } = input.data;
    const board = await requireBoard(buildingId);
    const result = await setVisibility(board, documentId, visibility, unitId ?? null);
    if (!result.ok) return failure(locale, result.code === "not_found" ? "not_found" : "invalid");
    revalidatePath(drivePath(locale, buildingId), "layout");
    const t = await getTranslations({ locale, namespace: "Documents" });
    return { status: "success" as const, message: t("visibilitySaved") };
  });
}

export async function setPublishedAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = SetPublishedInput.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid");
  return guarded(locale, async () => {
    const { buildingId, documentId, published } = input.data;
    const board = await requireBoard(buildingId);
    const result = await setPublished(board, documentId, published);
    const t = await getTranslations({ locale, namespace: "Documents" });
    if (!result.ok) {
      return result.code === "not_ready"
        ? failure(locale, "conflict", { message: t("notReady") })
        : failure(locale, "not_found");
    }
    revalidatePath(drivePath(locale, buildingId), "layout");
    const message = !published
      ? t("unpublished")
      : result.audience
        ? t("publishedFor", { count: result.audience })
        : t("publishedBoard");
    return { status: "success" as const, message };
  });
}

export async function retryDocumentAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = DocumentRef.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid");
  return guarded(locale, async () => {
    const { buildingId, documentId } = input.data;
    const board = await requireBoard(buildingId);
    const runId = crypto.randomUUID();
    const result = await retryDocument(board, documentId, runId);
    const t = await getTranslations({ locale, namespace: "Documents" });
    if (!result.ok) {
      return result.code === "not_failed"
        ? failure(locale, "conflict", { message: t("notFailed") })
        : failure(locale, "not_found");
    }
    await getEnv().INGEST_QUEUE.send({
      v: 1,
      kind: "ingest",
      requestId: crypto.randomUUID(),
      documentId,
      buildingId,
      actorUserId: result.uploaderId,
      contentVersion: result.contentVersion,
      step: result.step,
      runId,
    });
    revalidatePath(drivePath(locale, buildingId), "layout");
    return { status: "success" as const, message: t("retrying") };
  });
}

// ─── Keyset pagination ─────────────────────────────────────────────────────

export type MoreDocuments =
  { ok: true; rows: DriveRow[]; nextCursor: string | null } | { ok: false; message: string };

/** "Načíst dalších 20" (C§20): the next page of the same filtered list. */
export async function loadMoreDocumentsAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<MoreDocuments> {
  const locale = asLocale(rawLocale);
  const input = LoadMoreInput.safeParse(raw);
  const cursor = input.success ? decodeCursor(input.data.cursor) : null;
  const errors = await getTranslations({ locale, namespace: "Errors" });
  if (!input.success || !cursor) return { ok: false, message: errors("invalid") };
  try {
    const viewer = await requireMember(input.data.buildingId);
    const board = viewer.role === "board";
    const page = await listDocuments(viewer, driveFilters(input.data.search, board), cursor);
    const rows = await driveRows(locale, viewer.buildingId, board, page.items);
    return { ok: true, rows, nextCursor: page.nextCursor };
  } catch (error) {
    if (!(error instanceof AccessError)) createLogger().error("action.failed", { error });
    return { ok: false, message: errors(error instanceof AccessError ? "notFound" : "internal") };
  }
}

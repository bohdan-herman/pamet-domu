import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { STAGES } from "@/lib/documents";
import type { DocumentControlsLabels } from "./components/document-controls";
import type { PdfViewerLabels } from "./components/pdf-viewer";
import type { StageTrackerLabels } from "./components/stage-tracker";
import type { UploadLabels } from "./components/upload-document";

/** Labels for the client components, from the Documents and Upload messages. */
export async function documentLabels(locale: Locale) {
  const t = await getTranslations({ locale, namespace: "Documents" });
  const u = await getTranslations({ locale, namespace: "Upload" });
  // Templates keep their {placeholders}: the client fills them in.
  const raw = (key: string) => t.raw(key) as string;
  const rawUpload = (key: string) => u.raw(key) as string;

  const tracker: StageTrackerLabels = {
    stages: STAGES.map((stage) => t(`stage_${stage}`)),
    list: t("stagesLabel"),
    stepOf: raw("stepOf"),
    done: raw("stageDone"),
    processedIn: raw("processedIn"),
    processedOn: raw("processedOn"),
  };

  const upload = (trigger: string): UploadLabels => ({
    trigger,
    title: u("title"),
    zone: u("zone"),
    dropHere: u("dropHere"),
    limits: u("limits"),
    notPdf: u("notPdf"),
    tooLarge: rawUpload("tooLarge"),
    fileRequired: u("fileRequired"),
    audience: u("audience"),
    visBoard: u("visBoard"),
    visBoardHint: u("visBoardHint"),
    visOwners: u("visOwners"),
    visOwnersHint: u("visOwnersHint"),
    visUnit: u("visUnit"),
    visUnitHint: u("visUnitHint"),
    unit: u("unit"),
    unitChoose: u("unitChoose"),
    visibilityRequired: u("visibilityRequired"),
    unitRequired: u("unitRequired"),
    publishLater: u("publishLater"),
    submit: u("submit"),
    cancel: u("cancel"),
    close: u("close"),
    preparing: u("preparing"),
    progress: rawUpload("progress"),
    progressLabel: u("progressLabel"),
    open: u("open"),
    interrupted: u("interrupted"),
    retry: u("retry"),
    done: u("done"),
  });

  const controls: DocumentControlsLabels = {
    audience: t("audience"),
    visBoard: u("visBoard"),
    visOwners: u("visOwners"),
    visUnit: u("visUnit"),
    unit: u("unit"),
    unitChoose: u("unitChoose"),
    save: t("saveVisibility"),
    publication: t("publication"),
    publish: t("publish"),
    unpublish: t("unpublish"),
    publishHint: t("publishHint"),
    publishedHint: t("publishedHint"),
    notReady: t("notReady"),
    retry: t("retry"),
  };

  const viewer = (title: string): PdfViewerLabels => ({
    viewer: t("viewerLabel", { title }),
    failed: t("viewerFailed"),
    retry: t("retry"),
    progress: raw("viewerProgress"),
    pageOf: raw("pageOf"),
    prev: t("prevPage"),
    next: t("nextPage"),
    goTo: t("goToPage"),
    scanned: t("transcribedBanner"),
    download: t("download"),
  });

  return { t, tracker, upload, controls, viewer };
}

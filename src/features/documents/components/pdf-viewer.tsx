"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as Pdfjs from "pdfjs-dist";
import { Alert } from "@/components/ui/form-alert";
import { matchItems } from "@/lib/highlight";

export interface PdfViewerLabels {
  viewer: string;
  failed: string;
  retry: string;
  progress: string; // "{loaded} z {total} MB"
  pageOf: string; // "s. {n} z {total}"
  prev: string;
  next: string;
  goTo: string;
  scanned: string;
  download: string;
}

/**
 * pdf.js is not bundled: scripts/copy-pdfjs.ts copies its build to
 * /public/pdfjs at install, and the viewer imports it at runtime, so the
 * route's JS stays within budget and the Worker never contains it (M2.8).
 */
const PDFJS_URL = "/pdfjs/pdf.min.mjs";
const PDFJS_WORKER_URL = "/pdfjs/pdf.worker.min.mjs";
const MAX_WIDTH = 900;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/** The rectangle around all boxes, for the one-time flash ring. */
function bounds(boxes: Box[]): Box {
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  return { left, top, width: right - left, height: bottom - top };
}

async function loadPdfjs(): Promise<typeof Pdfjs> {
  // An absolute URL built at runtime: a string literal here survives into
  // the server chunk of this client component, where OpenNext's esbuild
  // pass tries to resolve it as a file and fails the Worker build.
  const url = new URL(PDFJS_URL, window.location.origin).href;
  const pdfjs = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ url
  )) as typeof Pdfjs;
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  return pdfjs;
}

/**
 * Scrolls only the nearest scrolling ancestor (or the window) so the box
 * sits in its upper third, and the zoomed frame sideways so the box is
 * centred, or, when it is wider than the frame, so its lines start 16 px
 * from the left edge (design re-check N-12): never the sheet or the page
 * around the viewer (C§22.6).
 */
function bringIntoView(box: HTMLElement, frame: HTMLElement | null) {
  const rect = box.getBoundingClientRect();
  if (frame && frame.scrollWidth > frame.clientWidth) {
    const frameRect = frame.getBoundingClientRect();
    const offset = rect.width > frame.clientWidth - 32 ? 16 : (frame.clientWidth - rect.width) / 2;
    frame.scrollLeft += rect.left - frameRect.left - offset;
  }
  for (let node = box.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
      node.scrollTop += rect.top - node.getBoundingClientRect().top - node.clientHeight / 3;
      return;
    }
  }
  window.scrollTo({ top: window.scrollY + rect.top - window.innerHeight / 3 });
}

/**
 * Document viewer (04-screens § 5, C§22.6): one page at fit width (max
 * 900 px) on paper, page n of N, previous/next, go to page; ← → and
 * PageUp/PageDown. Pages load lazily over Range requests from the file
 * route, which checks access on every request. A cited passage (`highlight`)
 * is marked on its page from the page's text layer, scrolled into the upper
 * third of the view, and ringed once (C§22.6). `zoom` renders the page
 * larger than the frame (the phone sheet: 1.5× fit width, scrolled to the
 * passage sideways too).
 */
export function PdfViewer({
  fileUrl,
  initialPage,
  highlight,
  transcribedPages,
  locale,
  labels,
  zoom = 1,
}: {
  fileUrl: string;
  initialPage: number;
  zoom?: number;
  /** The cited text on `initialPage`. */
  highlight?: string | null;
  transcribedPages: number[];
  locale: string;
  labels: PdfViewerLabels;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<Pdfjs.PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(initialPage);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);

  useEffect(() => {
    let cancelled = false;
    let task: { destroy(): Promise<void> } | null = null;
    (async () => {
      const pdfjs = await loadPdfjs();
      const loading = pdfjs.getDocument({
        url: fileUrl,
        disableAutoFetch: true,
        disableStream: true,
        rangeChunkSize: 65536,
      });
      task = loading;
      loading.onProgress = ({ loaded, total }: { loaded: number; total: number }) =>
        setProgress({ loaded, total });
      const document = await loading.promise;
      if (!cancelled) setPdf(document);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [fileUrl, attempt]);

  const total = pdf?.numPages ?? 0;
  const go = useCallback(
    (to: number) => setPage((current) => (total ? Math.min(Math.max(1, to), total) : current)),
    [total],
  );

  useEffect(() => {
    if (!pdf || !canvas.current || !frame.current) return;
    let cancelled = false;
    let render: { cancel(): void; promise: Promise<void> } | null = null;
    (async () => {
      const pdfPage = await pdf.getPage(page);
      if (cancelled || !canvas.current || !frame.current) return;
      const width = Math.min(frame.current.clientWidth, MAX_WIDTH) * zoom;
      const base = pdfPage.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = pdfPage.getViewport({ scale: (width / base.width) * ratio });
      const target = canvas.current;
      target.width = Math.floor(viewport.width);
      target.height = Math.floor(viewport.height);
      target.style.width = `${Math.floor(viewport.width / ratio)}px`;
      target.style.height = `${Math.floor(viewport.height / ratio)}px`;
      render = pdfPage.render({ canvas: target, viewport });
      await render.promise;
      if (cancelled || !highlight || page !== initialPage) {
        setBoxes([]);
        return;
      }
      const pdfjs = await loadPdfjs();
      const content = await pdfPage.getTextContent();
      const items = content.items.flatMap((item) => ("str" in item ? [item] : []));
      const cssViewport = pdfPage.getViewport({ scale: width / base.width });
      const found = matchItems(
        items.map((item) => item.str),
        highlight,
      ).flatMap((index) => {
        const item = items[index];
        if (!item) return [];
        const [, b = 0, , d = 0, x = 0, y = 0] = pdfjs.Util.transform(
          cssViewport.transform,
          item.transform,
        );
        const height = Math.hypot(b, d);
        return [{ left: x, top: y - height, width: item.width * cssViewport.scale, height }];
      });
      if (!cancelled) setBoxes(found);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [pdf, page, highlight, initialPage, zoom]);

  const firstBox = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (firstBox.current) bringIntoView(firstBox.current, frame.current);
  }, [boxes]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
        return;
      if (event.key === "ArrowRight" || event.key === "PageDown") go(page + 1);
      if (event.key === "ArrowLeft" || event.key === "PageUp") go(page - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, page]);

  const mb = (bytes: number) =>
    new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(bytes / (1024 * 1024));

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{labels.failed}</Alert>
        <div className="flex gap-3">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            {labels.retry}
          </button>
          <a className="btn btn-ghost" href={`${fileUrl}?download=1`}>
            {labels.download}
          </a>
        </div>
      </div>
    );
  }

  return (
    <section aria-label={labels.viewer} className="flex flex-col gap-3">
      {transcribedPages.includes(page) ? <Alert tone="info">{labels.scanned}</Alert> : null}
      <div ref={frame} className={`w-full max-w-[900px] ${zoom > 1 ? "overflow-x-auto" : ""}`}>
        {pdf ? (
          <div className="relative w-fit">
            <canvas
              ref={canvas}
              className="border border-line bg-paper"
              aria-label={fill(labels.pageOf, { n: page, total })}
            />
            {boxes.map((box, index) => (
              <span
                key={`hl-${index}`}
                ref={index === 0 ? firstBox : undefined}
                aria-hidden
                className="hl-box"
                style={box}
              />
            ))}
            {boxes.length > 0 ? (
              <span aria-hidden className="hl-flash" style={bounds(boxes)} />
            ) : null}
          </div>
        ) : (
          <div className="flex aspect-[1/1.414] w-full flex-col items-center justify-center gap-2 skeleton skeleton-delay">
            {progress && progress.total > 10 * 1024 * 1024 ? (
              <span className="text-caption text-ink-muted">
                {fill(labels.progress, { loaded: mb(progress.loaded), total: mb(progress.total) })}
              </span>
            ) : null}
          </div>
        )}
      </div>
      {pdf ? (
        <nav className="flex flex-wrap items-center gap-2" aria-label={labels.viewer}>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => go(page - 1)}
            disabled={page <= 1}
            aria-label={labels.prev}
          >
            <ChevronLeft aria-hidden strokeWidth={1.75} />
          </button>
          <span className="text-sm tabular-nums" aria-live="polite">
            {fill(labels.pageOf, { n: page, total })}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => go(page + 1)}
            disabled={page >= total}
            aria-label={labels.next}
          >
            <ChevronRight aria-hidden strokeWidth={1.75} />
          </button>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = Number(new FormData(event.currentTarget).get("page"));
              if (Number.isInteger(value)) go(value);
            }}
          >
            <label htmlFor="viewer-page" className="sr-only">
              {labels.goTo}
            </label>
            <input
              id="viewer-page"
              name="page"
              type="number"
              inputMode="numeric"
              min={1}
              max={total}
              defaultValue={page}
              key={page}
              className="input w-20"
            />
            <button type="submit" className="btn btn-secondary">
              {labels.goTo}
            </button>
          </form>
        </nav>
      ) : null}
    </section>
  );
}

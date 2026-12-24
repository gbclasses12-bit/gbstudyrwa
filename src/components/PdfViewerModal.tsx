import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfViewerModalProps {
  title: string;
  url: string;
  onClose: () => void;
}

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  containerWidth: number;
}

function PdfPageCanvas({
  pdf,
  pageNumber,
  scale,
  containerWidth,
}: PdfPageCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    pdf
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = Math.max(300, Math.min(containerWidth - 24, 920));
        const fitScale = targetWidth / baseViewport.width;
        const cssScale = fitScale * scale;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const viewport = page.getViewport({ scale: cssScale });
        const outputScale = dpr;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform =
          outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform,
        });

        return renderTask.promise.then(() => {
          if (!cancelled) setRendered(true);
        });
      })
      .catch(() => {
        // Ignore cancelled render task
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [containerWidth, pageNumber, pdf, scale, visible]);

  return (
    <div
      ref={hostRef}
      className="relative flex min-h-[320px] items-center justify-center rounded-lg bg-white shadow-lg"
    >
      {!rendered && (
        <div className="absolute inset-0 grid place-items-center text-xs text-zinc-500">
          Loading page {pageNumber}...
        </div>
      )}
      <canvas ref={canvasRef} className="block rounded-lg" />
      <span className="absolute bottom-2 right-2 rounded bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
        {pageNumber}
      </span>
    </div>
  );
}

export function PdfViewerModal({ title, url, onClose }: PdfViewerModalProps) {
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 900
  );

  const proxiedUrl = url.startsWith('/api/proxy/')
    ? url
    : `/api/proxy/pdf?url=${encodeURIComponent(url)}`;

  useEffect(() => {
    const updateWidth = () => {
      if (scrollAreaRef.current) {
        setContainerWidth(scrollAreaRef.current.clientWidth);
      } else {
        setContainerWidth(window.innerWidth);
      }
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let activeDoc: PDFDocumentProxy | null = null;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);

    const loadingTask = pdfjsLib.getDocument({
      url: proxiedUrl,
      withCredentials: false,
    });

    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.cleanup().catch(() => {});
          return;
        }
        activeDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to render PDF document. Please retry.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy().catch(() => {});
      if (activeDoc) {
        void activeDoc.cleanup().catch(() => {});
      }
    };
  }, [proxiedUrl, reloadSeq]);

  const safeDownloadName = `${(title || 'GB-STUDY-Notes')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 80)}.pdf`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2 border-b bg-background px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-foreground sm:text-base">
            {title}
          </h3>
          {numPages > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {numPages} {numPages === 1 ? 'page' : 'pages'}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-1 rounded-md border bg-muted/40 px-1.5 py-1 sm:flex">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="cursor-pointer rounded p-1 text-foreground hover:bg-muted"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[44px] text-center text-xs font-medium text-foreground">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="cursor-pointer rounded p-1 text-foreground hover:bg-muted"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <a
            href={proxiedUrl}
            download={safeDownloadName}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#5a4bda] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#493ac7] dark:bg-[#29ff94] dark:text-black"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close PDF viewer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollAreaRef}
        className="flex-1 overflow-y-auto bg-zinc-900 px-3 py-4 sm:px-6"
      >
        {loading ? (
          <div className="grid h-full min-h-[300px] place-items-center text-center text-white">
            <div className="flex flex-col items-center gap-3">
              <div className="h-9 w-9 animate-spin rounded-full border-4 border-zinc-700 border-t-[#29ff94]" />
              <p className="text-sm text-zinc-300">Loading PDF...</p>
            </div>
          </div>
        ) : error ? (
          <div className="grid h-full min-h-[300px] place-items-center text-center text-white">
            <div className="max-w-sm rounded-xl border border-zinc-800 bg-zinc-950 p-6">
              <p className="text-sm font-semibold text-white">{error}</p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setReloadSeq((n) => n + 1)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <a
                  href={proxiedUrl}
                  download={safeDownloadName}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
              </div>
            </div>
          </div>
        ) : pdfDoc ? (
          <div className="mx-auto flex max-w-4xl flex-col items-center gap-4">
            {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
              <PdfPageCanvas
                key={pageNum}
                pdf={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                containerWidth={containerWidth}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Document, Page, pdfjs } from "react-pdf";
import { FiChevronLeft, FiChevronRight, FiMinus, FiPlus, FiSidebar } from "react-icons/fi";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
const options = { cMapUrl: "/pdfjs/cmaps/", standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/", isEvalSupported: false };

// Only nearby pages allocate canvases, including in the thumbnail sidebar.
function PdfPage({ page, width, thumbnail = false, onVisible }: { page: number; width: number; thumbnail?: boolean; onVisible?: (page: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { root: element.closest("[data-pdf-scroll]"), rootMargin: "400px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (!element || !onVisible) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) onVisible(page); }, { root: element.closest("[data-pdf-scroll]"), rootMargin: "0px 0px -65% 0px", threshold: 0 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [page, onVisible]);

  return <div ref={ref} data-page={thumbnail ? undefined : page} className={`preview-pdf-sheet shrink-0 bg-white text-gray-900 ${thumbnail ? "is-thumbnail" : ""}`} style={{ width, minHeight: width * ratio }}>
    {visible && <Page pageNumber={page} width={width} devicePixelRatio={thumbnail ? 1 : Math.min(window.devicePixelRatio, 2)} renderAnnotationLayer={false} renderTextLayer={!thumbnail} loading={<p className="p-2 text-xs text-gray-500">Loading page {page}…</p>} error={<p className="p-2 text-xs text-gray-500">Could not render page {page}.</p>} onLoadSuccess={(loaded) => { const view = loaded.getViewport({ scale: 1 }); setRatio(view.height / view.width); }} />}
  </div>;
}

export default function PdfPreview({ file, leadingTarget, actionsTarget }: { file: Blob; leadingTarget: HTMLElement | null; actionsTarget: HTMLElement | null }) {
  const [pages, setPages] = useState(0);
  const [current, setCurrent] = useState(1);
  const [sidebar, setSidebar] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(600);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);

  const observeViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(100, Math.min(900, entry.contentRect.width - 32))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function goTo(page: number) {
    const target = Math.min(pages, Math.max(1, page));
    setCurrent(target);
    const element = viewport.current?.querySelector<HTMLElement>(`[data-page="${target}"]`);
    if (element && viewport.current) viewport.current.scrollTo({ top: element.offsetTop - 16, behavior: "instant" });
  }

  return <div className="flex h-full min-h-0 flex-col">
    {leadingTarget && createPortal(<button type="button" className="preview-button" aria-label="Toggle page sidebar" title="Toggle page sidebar" aria-expanded={sidebar} onClick={() => setSidebar((value) => !value)}><FiSidebar /></button>, leadingTarget)}
    {actionsTarget && createPortal(<>
      <button type="button" className="preview-button" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))}><FiMinus /></button>
      <button type="button" className="preview-button preview-zoom-label" aria-label="Reset PDF zoom" title="Reset zoom" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" className="preview-button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 2} onClick={() => setZoom((value) => Math.min(2, value + 0.25))}><FiPlus /></button>
    </>, actionsTarget)}
    <Document className="preview-pdf-document" file={file} options={options} suspense={false} loading={<p className="p-6 text-sm text-secondary" role="status">Loading PDF…</p>} error={<p className="p-6 text-sm text-secondary" role="status">This PDF could not be opened. It may be damaged or unsupported.</p>} onLoadSuccess={({ numPages }) => setPages(numPages)} onPassword={() => setPasswordRequired(true)}>
      {passwordRequired ? <p className="p-6 text-sm text-secondary" role="status">This PDF requires a password. Download it and open it in your PDF reader.</p> : <>
        {sidebar && <aside className="preview-pdf-sidebar" aria-label="PDF pages" data-pdf-scroll>
          {Array.from({ length: pages }, (_, index) => <button type="button" key={index} aria-label={`Go to page ${index + 1}`} aria-current={current === index + 1 ? "page" : undefined} className="preview-thumbnail" onClick={() => goTo(index + 1)}><span className="preview-thumbnail-frame"><PdfPage page={index + 1} width={96} thumbnail /></span><span className="preview-thumbnail-number">{index + 1}</span></button>)}
        </aside>}
        <div ref={observeViewport} className="preview-pdf-pages" data-pdf-scroll tabIndex={0} aria-label="PDF document pages">
          <div className="flex min-w-full w-max flex-col items-center gap-4 p-4">{Array.from({ length: pages }, (_, index) => <PdfPage key={index} page={index + 1} width={width * zoom} onVisible={setCurrent} />)}</div>
        </div>
      </>}
    </Document>
    {pages > 0 && <nav className="preview-pdf-navigation" aria-label="PDF page navigation">
      <button type="button" className="preview-button" aria-label="Previous PDF page" disabled={current <= 1} onClick={() => goTo(current - 1)}><FiChevronLeft /></button>
      <span className="text-xs tabular-nums" aria-live="polite">{current} / {pages}</span>
      <button type="button" className="preview-button" aria-label="Next PDF page" disabled={current >= pages} onClick={() => goTo(current + 1)}><FiChevronRight /></button>
    </nav>}
  </div>;
}
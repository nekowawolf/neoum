"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FiDownload, FiRotateCcw, FiX, FiZoomIn, FiZoomOut } from "react-icons/fi";

export default function ImagePreview({ original, fallback, name, onClose, onDownload }: { original?: Blob; fallback?: string; name: string; onClose: () => void; onDownload?: () => void }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const [bounds, setBounds] = useState({ width: 600, height: 400 });
  const [natural, setNatural] = useState({ width: 1, height: 1 });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(([entry]) => setBounds({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const url = original ? URL.createObjectURL(original) : fallback;
    if (imageRef.current && url) imageRef.current.src = url;
    return () => { if (original && url) URL.revokeObjectURL(url); };
  }, [original, fallback]);

  const fit = Math.min(1, Math.max(1, bounds.width - 32) / natural.width, Math.max(1, bounds.height - 32) / natural.height);
  const imageWidth = natural.width * fit * zoom;
  const imageHeight = natural.height * fit * zoom;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = Math.max(0, (imageWidth + 32 - bounds.width) / 2);
    viewport.scrollTop = Math.max(0, (imageHeight + 32 - bounds.height) / 2);
  }, [imageWidth, imageHeight, bounds.width, bounds.height]);

  return <div className="image-preview-viewer">
    <div className="image-preview-toolbar" role="toolbar" aria-label="Image preview controls">
      <button type="button" className="preview-button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 4 || !loaded || failed} onClick={() => setZoom((value) => Math.min(4, value + 0.25))}><FiZoomIn /></button>
      <button type="button" className="preview-button" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 1 || !loaded || failed} onClick={() => setZoom((value) => Math.max(1, value - 0.25))}><FiZoomOut /></button>
      <button type="button" className="preview-button" aria-label="Reset image zoom" title={`Reset zoom (${Math.round(zoom * 100)}%)`} disabled={zoom === 1} onClick={() => setZoom(1)}><FiRotateCcw /></button>
      {onDownload && <button type="button" className="preview-button" aria-label="Download original file" title="Download original" onClick={onDownload}><FiDownload /></button>}
      <button ref={closeRef} type="button" className="preview-button" aria-label="Close file preview" title="Close" onClick={onClose}><FiX /></button>
      <span className="sr-only" role="status" aria-live="polite">Image zoom {Math.round(zoom * 100)}%</span>
    </div>
    <div ref={viewportRef} className="image-preview-viewport" tabIndex={0} aria-label="Image canvas. Scroll or drag to pan when zoomed." style={{ cursor: zoom > 1 ? "grab" : "auto" }} onClick={(event) => {
      if (zoom === 1 && (event.target === event.currentTarget || event.target === event.currentTarget.firstElementChild)) onClose();
    }} onPointerDown={(event) => {
      if (zoom <= 1 || event.pointerType !== "mouse" || event.button !== 0) return;
      const viewport = event.currentTarget;
      drag.current = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      viewport.setPointerCapture(event.pointerId);
    }} onPointerMove={(event) => {
      if (!drag.current) return;
      event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
      event.currentTarget.scrollTop = drag.current.top - (event.clientY - drag.current.y);
    }} onPointerUp={(event) => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
      <div className="image-preview-stage" style={{ width: Math.max(bounds.width, imageWidth + 32), minHeight: Math.max(bounds.height, imageHeight + 32) }}>
        {/* Browser-local URLs never pass through the Next.js image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={imageRef} alt={name} draggable={false} style={{ width: imageWidth, height: imageHeight }} className={`block max-w-none select-none object-contain ${failed ? "hidden" : ""}`} onLoad={(event) => { setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); setLoaded(true); }} onError={() => setFailed(true)} />
        {!loaded && !failed && <p className="image-preview-status" role="status">Loading image…</p>}
        {failed && <p className="image-preview-status" role="status">This image could not be displayed in your browser.</p>}
      </div>
    </div>
    <p className="image-preview-filename" title={name}>{name}{!original && <span className="sr-only"> · Saved image preview</span>}</p>
  </div>;
}
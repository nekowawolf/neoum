"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { motion, useIsPresent, useReducedMotion } from "framer-motion";
import { FiCopy, FiDownload, FiMaximize, FiMinimize, FiX } from "react-icons/fi";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import type { ChatAttachment } from "@/types/chat";
import { formatFileSize, getAttachmentKind, getFileExtension, isImageAttachment } from "@/utils/attachments";
import "@/styles/attachment-preview.css";

const loading = () => <PreviewStatus />;
const ImagePreview = dynamic(() => import("./preview/ImagePreview"), { loading });
const TextPreview = dynamic(() => import("./preview/TextPreview"), { loading });
const CsvPreview = dynamic(() => import("./preview/CsvPreview"), { loading });
const PdfPreview = dynamic(() => import("./preview/PdfPreview"), { ssr: false, loading });
const DocxPreview = dynamic(() => import("./preview/DocxPreview"), { ssr: false, loading });

export function PreviewStatus({ error }: { error?: string }) {
  return <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-secondary" role="status">{error ? <p>{error}</p> : <><NeoumLoading size={32} label="Loading file preview" /><span>Loading preview…</span></>}</div>;
}

export default function AttachmentPreview({ attachment, original, expanded, fullscreen, mobile, onToggleExpanded, onClose }: { attachment: ChatAttachment; original?: Blob; expanded: boolean; fullscreen: boolean; mobile: boolean; onToggleExpanded: () => void; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const [pdfLeading, setPdfLeading] = useState<HTMLDivElement | null>(null);
  const [pdfActions, setPdfActions] = useState<HTMLDivElement | null>(null);
  const [copying, setCopying] = useState(false);
  const present = useIsPresent();
  const reduceMotion = useReducedMotion();
  const kind = getAttachmentKind(attachment.name);
  const image = isImageAttachment(attachment);
  const canCopy = original && ["code", "json", "txt", "csv"].includes(kind);
  const extension = getFileExtension(attachment.name);

  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>("button[aria-label='Close file preview']")?.focus({ preventScroll: true });
  }, [attachment.id]);

  useEffect(() => {
    if (!present) return;
    function keyboard(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
      if (event.key !== "Tab" || !fullscreen) return;
      const focusable = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, textarea, iframe, [tabindex="0"]') ?? []).filter((element) => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panel.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel.current?.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [fullscreen, onClose, present]);

  async function copy() {
    if (!original) return;
    if (original.size > 2 * 1024 * 1024) {
      toast.info("This file is too large to copy at once. Select the text you need instead.");
      return;
    }
    setCopying(true);
    try {
      await navigator.clipboard.writeText(await original.text());
      toast.success("File contents copied.");
    } catch {
      toast.error("Could not copy. Please select and copy the text manually.");
    } finally {
      setCopying(false);
    }
  }

  function download() {
    if (!original) return;
    const url = URL.createObjectURL(original);
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <motion.section ref={panel} role={fullscreen ? "dialog" : "region"} aria-modal={fullscreen || undefined} aria-label={`${image ? "Image" : "File"} preview: ${attachment.name}`} id="attachment-preview" inert={!present} aria-hidden={!present || undefined}
    initial={image ? false : { opacity: 0, x: reduceMotion ? 0 : 32 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: image ? 1 : 0, x: reduceMotion || image ? 0 : 32 }} transition={{ duration: reduceMotion || image ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
    className={`attachment-preview ${image ? "transition-none" : "transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[resizing=true]/preview:transition-none motion-reduce:transition-none"} ${!present ? "pointer-events-none" : ""} ${image ? "image-lightbox" : fullscreen ? "is-expanded" : ""}`}>
    {image ? <ImagePreview key={attachment.id} original={original} fallback={attachment.previewUrl} name={attachment.name} onClose={onClose} onDownload={original ? download : undefined} /> : <>
    <header className="preview-header">
      {kind === "pdf" && <div ref={setPdfLeading} className="preview-header-leading" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={attachment.name}>{attachment.name}</p>
        <p className="sr-only">{extension.toUpperCase() || "FILE"} · {formatFileSize(attachment.size)}{!original && " · Saved image preview"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {!mobile && <button type="button" className="preview-button preview-expand" aria-label={expanded ? "Exit fullscreen preview" : "Fullscreen preview"} title={expanded ? "Exit fullscreen" : "Fullscreen"} onClick={onToggleExpanded}>{expanded ? <FiMinimize /> : <FiMaximize />}</button>}
        {kind === "pdf" && <div ref={setPdfActions} className="preview-header-actions" />}
        {canCopy && <button type="button" className="preview-button" aria-label="Copy file contents" title="Copy" disabled={copying} onClick={copy}><FiCopy /></button>}
        {original && <button type="button" className="preview-button" aria-label="Download original file" title="Download original" onClick={download}><FiDownload /></button>}
        <button type="button" className="preview-button" aria-label="Close file preview" title="Close" onClick={onClose}><FiX /></button>
      </div>
    </header>
    <div key={attachment.id} className="preview-body">
      {original ? (
        kind === "pdf" ? <PdfPreview file={original} leadingTarget={pdfLeading} actionsTarget={pdfActions} /> : extension === "docx" ? <DocxPreview file={original} /> : kind === "csv" ? <CsvPreview file={original} /> : <TextPreview file={original} name={attachment.name} code={kind === "code" || kind === "json"} />
      ) : <PreviewStatus error="File preview is no longer available. Please attach the file again." />}
    </div>
    </>}
  </motion.section>;
}
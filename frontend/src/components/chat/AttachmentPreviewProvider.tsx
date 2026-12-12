"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import type { ChatAttachment } from "@/types/chat";
import { getAttachmentKind, getFileExtension, isImageAttachment } from "@/utils/attachments";
import { clearAttachmentFiles, getAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";
import { aiApi } from "@/lib/ai-api";
import "@/styles/attachment-preview.css";

const AttachmentPreview = dynamic(() => import("./AttachmentPreview"), { ssr: false });
const PreviewContext = createContext<(attachment: ChatAttachment) => void>(() => {});
const PreviewIdContext = createContext<string | null>(null);
const mobileQuery = "(max-width: 900px)";
const subscribe = (callback: () => void) => {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
};
const mobileSnapshot = () => window.matchMedia(mobileQuery).matches;

export function useAttachmentPreview() {
  return useContext(PreviewContext);
}

export function useAttachmentPreviewId() {
  return useContext(PreviewIdContext);
}

export default function AttachmentPreviewProvider({ children }: { children: ReactNode | ((filePreviewOpen: boolean) => ReactNode) }) {
  const [selected, setSelected] = useState<{ attachment: ChatAttachment; original?: Blob } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const layout = useRef<HTMLDivElement>(null);
  const openVersion = useRef(0);
  const requestedId = useRef<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(54);
  const mobile = useSyncExternalStore(subscribe, mobileSnapshot, () => false);
  const image = Boolean(selected && isImageAttachment(selected.attachment));
  const filePreviewOpen = Boolean(selected && !image);
  const fullscreen = Boolean(selected && (image || expanded || mobile));

  useEffect(() => () => { openVersion.current += 1; clearAttachmentFiles(); }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [fullscreen]);

  async function open(attachment: ChatAttachment) {
    if (requestedId.current === attachment.id) {
      close();
      return;
    }
    const version = ++openVersion.current;
    const kind = getAttachmentKind(attachment.name);
    const supported = isImageAttachment(attachment) || ["txt", "code", "json", "csv", "pdf"].includes(kind) || getFileExtension(attachment.name) === "docx";
    if (!supported) {
      toast.info("Preview is not supported for this file type.");
      return;
    }
    requestedId.current = attachment.id;
    let original = getAttachmentFile(attachment.id);
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!original && attachment.stored) {
      try {
        original = await aiApi.getAttachment(attachment);
        if (version !== openVersion.current) return;
        retainAttachmentFile(attachment.id, original);
      } catch (cause) {
        if (version === openVersion.current) {
          requestedId.current = selected?.attachment.id ?? null;
          toast.error(cause instanceof Error ? cause.message : "File preview could not be loaded.");
        }
        return;
      }
    }
    if (!original && !(isImageAttachment(attachment) && attachment.previewUrl)) {
      requestedId.current = selected?.attachment.id ?? null;
      toast.info("File preview is no longer available. Please attach the file again.");
      return;
    }
    trigger.current = activeElement;
    setExpanded(false);
    setSelected({ attachment, original });
  }

  function close() {
    const version = ++openVersion.current;
    requestedId.current = null;
    layout.current?.removeAttribute("data-resizing");
    setSelected(null);
    requestAnimationFrame(() => { if (version === openVersion.current && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); });
  }

  function resize(clientX: number) {
    const pixels = Math.max(360, Math.min(window.innerWidth - 360, window.innerWidth - clientX));
    setWidth(pixels / window.innerWidth * 100);
  }

  function trackResizeIndicator(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = Math.max(0, Math.min(bounds.height, event.clientY - bounds.top));
    event.currentTarget.style.setProperty("--preview-indicator-y", `${position}px`);
  }

  return <PreviewContext.Provider value={open}>
    <PreviewIdContext.Provider value={selected?.attachment.id ?? null}>
    <div ref={layout} className="preview-layout group/preview" data-preview-open={filePreviewOpen} data-preview-expanded={fullscreen} style={{ "--preview-width": `${width}vw` } as CSSProperties}>
      <div className="preview-chat-shell min-w-0 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[resizing=true]/preview:transition-none motion-reduce:transition-none" style={{ width: selected && !fullscreen ? `calc(100% - ${width}vw)` : "100%" }} inert={fullscreen} aria-hidden={fullscreen || undefined}>{typeof children === "function" ? children(filePreviewOpen) : children}</div>
      {selected && <>
        {!fullscreen && <div className="group/resizer fixed inset-y-0 right-[calc(var(--preview-width)-4px)] z-[55] w-2 cursor-col-resize touch-none max-[900px]:hidden" role="separator" aria-label="Resize file preview" aria-orientation="vertical" aria-valuemin={Math.round(360 / (typeof window !== "undefined" ? window.innerWidth : 1200) * 100)} aria-valuemax={Math.round((1 - 360 / (typeof window !== "undefined" ? window.innerWidth : 1200)) * 100)} aria-valuenow={Math.round(width)} tabIndex={0}
          onPointerEnter={trackResizeIndicator}
          onPointerDown={(event) => {
            event.preventDefault();
            trackResizeIndicator(event);
            event.currentTarget.setPointerCapture(event.pointerId);
            layout.current?.setAttribute("data-resizing", "true");
          }}
          onPointerMove={(event) => {
            trackResizeIndicator(event);
            if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event.clientX);
          }}
          onPointerUp={(event) => { event.currentTarget.releasePointerCapture(event.pointerId); layout.current?.removeAttribute("data-resizing"); }}
          onLostPointerCapture={() => layout.current?.removeAttribute("data-resizing")}
          onFocus={(event) => event.currentTarget.style.removeProperty("--preview-indicator-y")}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            resize(event.key === "Home" ? window.innerWidth - 360 : event.key === "End" ? 360 : window.innerWidth * (1 - width / 100) + (event.key === "ArrowLeft" ? -24 : 24));
          }}>
          <span aria-hidden="true" className="pointer-events-none absolute top-[var(--preview-indicator-y,50%)] left-0.5 h-[clamp(72px,16dvh,144px)] w-[3px] -translate-y-1/2 rounded-full bg-[linear-gradient(to_bottom,transparent,var(--send-bg)_30%,var(--send-bg)_70%,transparent)] opacity-0 transition-[top,opacity] duration-100 ease-out group-hover/resizer:opacity-45 group-focus-visible/resizer:opacity-45 group-data-[resizing=true]/preview:opacity-45 motion-reduce:transition-none" />
        </div>}
      </>}
      <AnimatePresence initial={false}>
        {selected && <AttachmentPreview key="attachment-preview" attachment={selected.attachment} original={selected.original} expanded={expanded} fullscreen={fullscreen} mobile={mobile} onToggleExpanded={() => setExpanded((value) => !value)} onClose={close} />}
      </AnimatePresence>
    </div>
    </PreviewIdContext.Provider>
  </PreviewContext.Provider>;
}
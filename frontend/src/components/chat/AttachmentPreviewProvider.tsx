"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import type { ChatAttachment } from "@/types/chat";
import { getAttachmentKind, getFileExtension, isImageAttachment } from "@/utils/attachments";
import { clearAttachmentFiles, getAttachmentFile } from "@/utils/attachmentFiles";
import "@/styles/attachment-preview.css";

const AttachmentPreview = dynamic(() => import("./AttachmentPreview"), { ssr: false });
const PreviewContext = createContext<(attachment: ChatAttachment) => void>(() => {});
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

export default function AttachmentPreviewProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<{ attachment: ChatAttachment; original?: Blob } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const layout = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(54);
  const mobile = useSyncExternalStore(subscribe, mobileSnapshot, () => false);
  const image = Boolean(selected && isImageAttachment(selected.attachment));
  const fullscreen = Boolean(selected && (image || expanded || mobile));

  useEffect(() => () => clearAttachmentFiles(), []);

  useEffect(() => {
    if (!fullscreen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [fullscreen]);

  function open(attachment: ChatAttachment) {
    const kind = getAttachmentKind(attachment.name);
    const supported = isImageAttachment(attachment) || ["txt", "code", "json", "csv", "pdf"].includes(kind) || getFileExtension(attachment.name) === "docx";
    if (!supported) {
      toast.info("Preview is not supported for this file type.");
      return;
    }
    const original = getAttachmentFile(attachment.id);
    if (!original && !(isImageAttachment(attachment) && attachment.previewUrl)) {
      toast.info("File preview is no longer available. Please attach the file again.");
      return;
    }
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setExpanded(false);
    setSelected({ attachment, original });
  }

  function close() {
    setSelected(null);
    requestAnimationFrame(() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); });
  }

  function resize(clientX: number) {
    const pixels = Math.max(360, Math.min(window.innerWidth - 360, window.innerWidth - clientX));
    setWidth(pixels / window.innerWidth * 100);
  }

  return <PreviewContext.Provider value={open}>
    <div ref={layout} className="preview-layout" data-preview-open={Boolean(selected && !image)} data-preview-expanded={fullscreen} style={{ "--preview-width": `${width}vw` } as CSSProperties}>
      <div className="preview-chat-shell" inert={fullscreen} aria-hidden={fullscreen || undefined}>{children}</div>
      {selected && <>
        {!fullscreen && <div className="preview-resizer" role="separator" aria-label="Resize file preview" aria-orientation="vertical" aria-valuemin={Math.round(360 / (typeof window !== "undefined" ? window.innerWidth : 1200) * 100)} aria-valuemax={Math.round((1 - 360 / (typeof window !== "undefined" ? window.innerWidth : 1200)) * 100)} aria-valuenow={Math.round(width)} tabIndex={0}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            layout.current?.setAttribute("data-resizing", "true");
          }}
          onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event.clientX); }}
          onPointerUp={(event) => { event.currentTarget.releasePointerCapture(event.pointerId); layout.current?.removeAttribute("data-resizing"); }}
          onLostPointerCapture={() => layout.current?.removeAttribute("data-resizing")}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            resize(event.key === "Home" ? window.innerWidth - 360 : event.key === "End" ? 360 : window.innerWidth * (1 - width / 100) + (event.key === "ArrowLeft" ? -24 : 24));
          }} />}
        <AttachmentPreview key={selected.attachment.id} attachment={selected.attachment} original={selected.original} expanded={expanded} fullscreen={fullscreen} mobile={mobile} onToggleExpanded={() => setExpanded((value) => !value)} onClose={close} />
      </>}
    </div>
  </PreviewContext.Provider>;
}
"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { BsFiletypeCsv, BsFiletypeDocx, BsFiletypeJson, BsFiletypeMp3, BsFiletypeMp4, BsFiletypePdf, BsFiletypePptx, BsFiletypeTxt } from "react-icons/bs";
import { FiX } from "react-icons/fi";
import { GoFileCode, GoFileZip } from "react-icons/go";
import { LuFileQuestion } from "react-icons/lu";
import NeoumLoading from "@/components/ui/neoumloading";
import { useAttachmentPreview, useAttachmentPreviewId } from "@/components/chat/AttachmentPreviewProvider";
import type { ChatAttachment } from "@/types/chat";
import { formatFileSize, getAttachmentKind, getFileExtension, isImageAttachment } from "@/utils/attachments";
import { aiApi } from "@/lib/ai-api";
import { getAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";

const FILE_ICONS = {
  docx: BsFiletypeDocx, pptx: BsFiletypePptx, csv: BsFiletypeCsv, code: GoFileCode,
  txt: BsFiletypeTxt, mp3: BsFiletypeMp3, mp4: BsFiletypeMp4, json: BsFiletypeJson,
  archive: GoFileZip, pdf: BsFiletypePdf, unknown: LuFileQuestion,
};

interface ChatAttachmentCardProps {
  file: ChatAttachment;
  preparing?: boolean;
  sent?: boolean;
  compact?: boolean;
  onRemove?: () => void;
}

export default function ChatAttachmentCard({ file: attachment, preparing = false, sent = false, compact = false, onRemove }: ChatAttachmentCardProps) {
  const openPreview = useAttachmentPreview();
  const previewOpen = useAttachmentPreviewId() === attachment.id;
  const [storedPreview, setStoredPreview] = useState<{ id: string; url: string } | null>(null);
  const file = storedPreview?.id === attachment.id && !attachment.previewUrl ? { ...attachment, previewUrl: storedPreview.url } : attachment;
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const [decodedPreview, setDecodedPreview] = useState<{ url: string; width: number; height: number } | null>(null);
  const { id, name, size, mimeType, stored, previewUrl } = attachment;
  useEffect(() => {
    if (!stored || previewUrl || !isImageAttachment({ name, mimeType })) return;
    let active = true;
    let url: string | undefined;
    void (async () => {
      const original = getAttachmentFile(id) ?? await aiApi.getAttachment({ id, name, size, mimeType, stored });
      if (!active) return;
      retainAttachmentFile(id, original);
      url = URL.createObjectURL(original);
      setStoredPreview({ id, url });
    })().catch(() => { /* Keep the file card usable when an image thumbnail cannot be restored. */ });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id, name, size, mimeType, stored, previewUrl]);
  useLayoutEffect(() => {
    if (compact || !file.previewUrl || (file.previewWidth && file.previewHeight)) return;
    const image = new Image();
    const url = file.previewUrl;
    image.onload = () => setDecodedPreview({ url, width: image.naturalWidth, height: image.naturalHeight });
    image.src = url;
    return () => { image.onload = null; };
  }, [compact, file.previewUrl, file.previewWidth, file.previewHeight]);
  const width = file.previewWidth ?? (decodedPreview && decodedPreview.url === file.previewUrl ? decodedPreview.width : undefined);
  const height = file.previewHeight ?? (decodedPreview && decodedPreview.url === file.previewUrl ? decodedPreview.height : undefined);
  const square = !width || !height || Math.min(width, height) / Math.max(width, height) >= 0.9;
  const limit = square ? 128 : 180;
  const scale = width && height ? Math.min(1, limit / Math.max(width, height)) : undefined;
  const isImage = isImageAttachment(file) && file.previewUrl && failedPreview !== file.previewUrl;
  const kind = getAttachmentKind(file.name);
  const Icon = FILE_ICONS[kind];
  const details = `${getFileExtension(file.name).toUpperCase() || "FILE"} · ${formatFileSize(file.size)}`;

  return (
    <div className={`group/attachment relative text-primary ${isImage ? compact ? "size-14 shrink-0 overflow-hidden rounded-[14px]" : sent ? `flex w-fit max-w-[180px] ${square ? "[--sent-image-limit:128px] mobile:[--sent-image-limit:96px]" : "[--sent-image-limit:180px]"}` : "size-16 overflow-hidden rounded-xl" : "flex min-h-14 w-52 max-w-full items-center gap-2.5 rounded-[14px] border border-solid border-divider bg-card-muted px-3 py-2"}`} aria-busy={preparing} title={`${file.name}\n${details}`}>
      {isImage ? (
        // Local blob/data previews do not need Next's remote image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={file.previewUrl} alt={file.name} width={compact ? 56 : sent && width && scale ? width * scale : undefined} height={compact ? 56 : sent && height && scale ? height * scale : undefined} style={sent && !compact && width && height ? { width: `min(${width}px, calc(var(--sent-image-limit) * ${width / Math.max(width, height)}))`, height: "auto", aspectRatio: `${width} / ${height}` } : undefined} className={sent && !compact ? "block min-w-0 max-h-[var(--sent-image-limit)] max-w-[min(var(--sent-image-limit),100%)] rounded-[14px] object-contain" : "block size-full object-cover"} onError={() => setFailedPreview(file.previewUrl ?? null)} />
      ) : (
        <>
          <span className="inline-flex shrink-0 basis-6 items-center justify-center text-2xl">
            {preparing ? <NeoumLoading size={24} label={`Preparing ${file.name}`} /> : <Icon aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium leading-[18px]">{file.name}</span>
            <span className="block truncate text-[10px] leading-4 text-muted">{details}</span>
          </span>
        </>
      )}
      {isImage && preparing && <span className="absolute inset-0 grid place-items-center bg-[var(--overlay-bg)]"><NeoumLoading size={24} label={`Preparing ${file.name}`} /></span>}
      <button type="button" disabled={preparing} aria-label={`${previewOpen ? "Close preview for" : "Preview"} ${file.name}`} aria-expanded={previewOpen} aria-controls={previewOpen ? "attachment-preview" : undefined} className="attachment-preview-trigger absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-send" onClick={() => openPreview(file)} />
      {onRemove && <button type="button" className="pointer-events-none absolute top-1 right-1 z-1 inline-flex size-5 items-center justify-center rounded-full border border-solid border-divider bg-primary text-xs text-background opacity-0 transition-opacity group-hover/attachment:pointer-events-auto group-hover/attachment:opacity-100 group-focus-within/attachment:pointer-events-auto group-focus-within/attachment:opacity-100 hover:bg-primary/85 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100" aria-label={`Remove ${file.name}`} onClick={onRemove}><FiX aria-hidden="true" /></button>}
    </div>
  );
}
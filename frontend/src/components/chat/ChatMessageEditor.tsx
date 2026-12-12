"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatAttachmentRail from "@/components/chat/ChatAttachmentRail";
import type { ChatAttachment, ChatMessage } from "@/types/chat";
import { getPastedAttachments, isImageAttachment, MAX_ATTACHMENT_SIZE, MAX_CHAT_ATTACHMENTS, prepareAttachment } from "@/utils/attachments";
import { releaseAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";

type DraftAttachment = ChatAttachment & { preparing?: boolean };

export default function ChatMessageEditor({ message, otherAttachmentCount, onSave, onCancel }: { message: ChatMessage; otherAttachmentCount: number; onSave: (content: string, files: ChatAttachment[]) => void; onCancel: () => void }) {
  const [text, setText] = useState(message.content);
  const [files, setFiles] = useState<DraftAttachment[]>(message.attachments);
  const [dragging, setDragging] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const count = useRef(message.attachments.length);
  const added = useRef(new Map<string, { controller: AbortController; url?: string }>());
  const canSave = (text.trim().length > 0 || files.length > 0) && !files.some((file) => file.preparing);

  useLayoutEffect(() => {
    textarea.current?.focus({ preventScroll: true });
    textarea.current?.setSelectionRange(message.content.length, message.content.length);
  }, [message.content]);

  useLayoutEffect(() => {
    if (!textarea.current) return;
    textarea.current.style.height = "auto";
    textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    const jobs = added.current;
    const reset = () => { depth.current = 0; setDragging(false); };
    window.addEventListener("dragend", reset);
    window.addEventListener("drop", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("drop", reset);
      window.removeEventListener("blur", reset);
      jobs.forEach((job, id) => { job.controller.abort(); if (job.url) URL.revokeObjectURL(job.url); releaseAttachmentFile(id); });
      jobs.clear();
    };
  }, []);

  function select(selected: FileList | File[] | null) {
    if (!selected?.length) return;
    const incoming = Array.from(selected);
    if (incoming.some((file) => file.size > MAX_ATTACHMENT_SIZE)) { toast.error("Each attachment must be 20 MB or smaller."); return; }
    if (otherAttachmentCount + count.current + incoming.length > MAX_CHAT_ATTACHMENTS) { toast.error("You can attach up to 20 files per chat."); return; }
    count.current += incoming.length;
    const drafts = incoming.map((file) => {
      const id = crypto.randomUUID();
      const url = isImageAttachment({ name: file.name, mimeType: file.type }) ? URL.createObjectURL(file) : undefined;
      added.current.set(id, { controller: new AbortController(), url });
      retainAttachmentFile(id, file);
      return { id, name: file.name, size: file.size, mimeType: file.type, previewUrl: url, preparing: true };
    });
    setFiles((current) => [...current, ...drafts]);
    drafts.forEach((draft, index) => {
      const job = added.current.get(draft.id)!;
      void prepareAttachment(incoming[index], job.controller.signal, job.url).then((preview) => {
        if (!job.controller.signal.aborted) setFiles((current) => current.map((file) => file.id === draft.id ? { ...file, ...preview, preparing: false } : file));
      }).catch(() => {
        if (job.controller.signal.aborted) return;
        remove(draft.id);
        toast.error(`Could not prepare "${draft.name}". Try another file.`);
      }).finally(() => { if (job.url) URL.revokeObjectURL(job.url); job.url = undefined; });
    });
  }

  function remove(id: string) {
    const job = added.current.get(id);
    job?.controller.abort();
    if (job?.url) URL.revokeObjectURL(job.url);
    if (job) { releaseAttachmentFile(id); added.current.delete(id); }
    count.current -= 1;
    setFiles((current) => current.filter((file) => file.id !== id));
  }

  return <form data-message-editor className={`message-editor ${dragging ? "is-dragging" : ""}`} onSubmit={(event) => {
    event.preventDefault();
    if (!canSave) return;
    const attachments = files.map(({ preparing: _preparing, ...file }) => { void _preparing; return file; });
    onSave(text, attachments);
    added.current.clear(); // Ownership transfers to the saved message.
  }} onDragEnter={(event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault(); event.stopPropagation(); depth.current += 1; setDragging(true);
  }} onDragOver={(event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy";
  }} onDragLeave={(event) => {
    event.stopPropagation(); depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false);
  }} onDrop={(event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault(); event.stopPropagation(); depth.current = 0; setDragging(false); select(event.dataTransfer.files);
  }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
    <div className="message-editor-scroll">
      {files.length > 0 && <ChatAttachmentRail label="Edit attachments">{files.map((file) => <li key={file.id} className="min-w-0 max-w-full"><ChatAttachmentCard file={file} preparing={file.preparing} onRemove={() => remove(file.id)} /></li>)}</ChatAttachmentRail>}
      <label className="sr-only" htmlFor={`edit-${message.id}`}>Edit your message</label>
      <textarea ref={textarea} id={`edit-${message.id}`} value={text} onChange={(event) => setText(event.target.value)} onPaste={(event) => {
        const incoming = getPastedAttachments(event.clipboardData);
        if (!incoming) return;
        event.preventDefault();
        select(incoming);
      }} maxLength={20000} rows={1} placeholder="Edit your message" className="message-editor-input" />
    </div>
    <div className="message-editor-footer">
      <button type="button" className="message-editor-attach" onClick={() => input.current?.click()}>Attach files</button>
      <span className="message-editor-hint">or drop files here</span>
      <div className="ml-auto flex gap-2">
        <button type="button" className="chat-action-button min-h-10 rounded-full border border-divider px-4 text-sm hover:bg-hover" onClick={onCancel}>Cancel</button>
        <button type="submit" className="chat-action-button primary-action min-h-10 rounded-full border border-divider px-4 text-sm disabled:opacity-40" disabled={!canSave}>Send</button>
      </div>
    </div>
    <input ref={input} type="file" multiple hidden aria-label="Choose edit attachments" onChange={(event) => { select(event.target.files); event.target.value = ""; }} />
    {dragging && <div className="message-editor-drop" role="status"><p>Drop files or images here</p><span>Up to 20 files per chat · 20 MB each</span></div>}
  </form>;
}
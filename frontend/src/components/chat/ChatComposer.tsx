"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AiOutlineFileAdd } from "react-icons/ai";
import { FiArrowUp, FiSquare } from "react-icons/fi";
import { toast } from "sonner";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatAttachmentRail from "@/components/chat/ChatAttachmentRail";
import ChatModelPicker from "@/components/chat/ChatModelPicker";
import ChatToolsMenu from "@/components/chat/ChatToolsMenu";
import type { ChatAttachment, ChatMessage, ThinkingLevel } from "@/types/chat";
import type { AIModel } from "@/lib/ai-api";
import { isImageAttachment, MAX_ATTACHMENT_SIZE, MAX_CHAT_ATTACHMENTS, prepareAttachment } from "@/utils/attachments";
import { releaseAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";

interface DraftAttachment extends ChatAttachment {
  preparing: boolean;
}

interface ChatComposerProps {
  onSend: (message: ChatMessage) => void;
  isDocked: boolean;
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
  isReplying: boolean;
  onStop: () => void;
  existingAttachmentCount: number;
  realAI?: boolean;
  models?: AIModel[];
  defaultModelId?: string | null;
  modelsLoading?: boolean;
  providerCount?: number;
  onSetDefaultModel?: (id: string) => Promise<void>;
  onRefreshModels?: () => Promise<unknown>;
  onAIError?: (message: string) => void;
}

export default function ChatComposer({ onSend, isDocked, model, thinking, onModelChange, onThinkingChange, isReplying, onStop, existingAttachmentCount, realAI, models, defaultModelId, modelsLoading, providerCount, onSetDefaultModel, onRefreshModels, onAIError }: ChatComposerProps) {
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const jobs = useRef(new Map<string, { controller: AbortController; url?: string }>());
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canSend = !isReplying && !attachments.some((file) => file.preparing) && (message.trim().length > 0 || attachments.length > 0);

  function removeAttachment(id: string) {
    const job = jobs.current.get(id);
    job?.controller.abort();
    if (job?.url) URL.revokeObjectURL(job.url);
    jobs.current.delete(id);
    releaseAttachmentFile(id);
    setAttachments((current) => current.filter((file) => file.id !== id));
  }

  const selectFiles = useCallback((files: FileList | null) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (selected.some((file) => file.size > MAX_ATTACHMENT_SIZE)) {
      toast.error("Each attachment must be 20 MB or smaller.");
      return;
    }
    if (existingAttachmentCount + jobs.current.size + selected.length > MAX_CHAT_ATTACHMENTS) {
      toast.error("You can attach up to 20 files per chat.");
      return;
    }

    const pending = selected.map((file) => {
      const id = crypto.randomUUID();
      const url = isImageAttachment({ name: file.name, mimeType: file.type }) ? URL.createObjectURL(file) : undefined;
      jobs.current.set(id, { controller: new AbortController(), url });
      retainAttachmentFile(id, file);
      return { id, name: file.name, size: file.size, mimeType: file.type, previewUrl: url, preparing: true };
    });
    setAttachments((current) => [...current, ...pending]);

    pending.forEach((attachment, index) => {
      const job = jobs.current.get(attachment.id)!;
      void prepareAttachment(selected[index], job.controller.signal, job.url).then((preview) => {
        if (job.controller.signal.aborted) return;
        setAttachments((current) => current.map((file) => file.id === attachment.id ? { ...file, ...preview, preparing: false } : file));
      }).catch(() => {
        if (job.controller.signal.aborted) return;
        jobs.current.delete(attachment.id);
        releaseAttachmentFile(attachment.id);
        setAttachments((current) => current.filter((file) => file.id !== attachment.id));
        toast.error(`Could not prepare "${attachment.name}". Try another file or image format.`);
      }).finally(() => {
        if (job.url) URL.revokeObjectURL(job.url);
        job.url = undefined;
      });
    });
  }, [existingAttachmentCount]);

  /* Cancel Work and Release Temporary Image URLs When the Draft Is Discarded */
  useEffect(() => {
    const pendingJobs = jobs.current;
    return () => {
      pendingJobs.forEach((job, id) => {
        job.controller.abort();
        releaseAttachmentFile(id);
        if (job.url) URL.revokeObjectURL(job.url);
      });
      pendingJobs.clear();
    };
  }, []);

  /* Native File Drags Anywhere in the Workspace, Without Blocking Text Drags */
  useEffect(() => {
    let depth = 0;
    const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const reset = () => { depth = 0; setDragging(false); };
    function enter(event: DragEvent) {
      if (!isFileDrag(event) || document.querySelector('dialog[open], [data-message-editor], .attachment-preview')) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    }
    function over(event: DragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer && !event.defaultPrevented) event.dataTransfer.dropEffect = document.querySelector('dialog[open], .attachment-preview') ? "none" : "copy";
    }
    function leave(event: DragEvent) {
      if (!isFileDrag(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    }
    function drop(event: DragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      reset();
      if (!document.querySelector('dialog[open], [data-message-editor], .attachment-preview')) selectFiles(event.dataTransfer?.files ?? null);
    }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") reset(); }
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", escape);
    };
  }, [selectFiles]);

  /* Auto-Growing Input Without Remounting the Composer */
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [message]);

  /* Draft Submission & Local Attachment Selection */
  function submit() {
    if (!canSend) return;
    onSend({ id: crypto.randomUUID(), content: message.trim(), attachments: attachments.map(({ id, name, size, mimeType, previewUrl, previewWidth, previewHeight }) => ({ id, name, size, mimeType, previewUrl, previewWidth, previewHeight })), model, thinking });
    jobs.current.clear();
    setMessage("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    textareaRef.current?.focus({ preventScroll: true });
  }

  return (
    <>
    {dragging && createPortal(
      <div className="fixed inset-0 z-100 grid place-items-center bg-[var(--overlay-bg)] p-6 text-primary backdrop-blur-[4px]" role="status" aria-live="polite">
        <div className="pointer-events-none flex w-full max-w-[400px] flex-col items-center text-center">
          <span className="mb-4 inline-flex text-[64px]"><AiOutlineFileAdd aria-hidden="true" /></span>
          <p className="text-base font-medium sm:text-lg">Drag files or images here to upload</p>
          <p className="mt-2 text-xs text-secondary sm:text-sm">Max 20 files per chat at 20MB each.</p>
        </div>
      </div>, document.body,
    )}
    <form className="relative rounded-[30px] p-2.5 mobile:rounded-[26px] mobile:p-2 focus-within:border-divider bg-card border border-solid border-divider" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {/* Selected Attachments */}
      <AnimatePresence initial={false}>
      {attachments.length > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0 } }} className="min-w-0 overflow-hidden">
          <ChatAttachmentRail label="Selected attachments">
          {attachments.map((file) => (
            <li key={file.id} className="min-w-0 max-w-full">
              <ChatAttachmentCard file={file} preparing={file.preparing} onRemove={() => removeAttachment(file.id)} />
            </li>
          ))}
          </ChatAttachmentRail>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Inline Message Input & Rotating Tools Trigger */}
      <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-2 mobile:grid-cols-[36px_minmax(0,1fr)_36px] mobile:gap-x-1.5 mobile:gap-y-0">
      <ChatToolsMenu placement={isDocked ? "top" : "bottom"} onUpload={() => fileRef.current?.click()} />
      <label htmlFor="chat-message" className="sr-only">Message Neoum</label>
      <textarea
        ref={textareaRef}
        id="chat-message"
        name="message"
        placeholder="Message Neoum"
        value={message}
        rows={1}
        maxLength={20000}
        className="block w-full min-w-0 min-h-6 max-h-[180px] resize-none border-0 border-none outline-none focus-visible:![outline-style:none] focus-visible:![outline-width:3px] focus-visible:![outline-color:currentColor] bg-transparent p-0 text-[15px] leading-6 mobile:text-[16px] text-primary placeholder:text-muted"
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
            event.preventDefault();
            submit();
          }
        }}
      />

      {/* Model Picker & Send Action */}
      <div className="flex min-w-0 items-center gap-1.5 mobile:col-start-3 mobile:justify-end mobile:gap-1">
        <div className="composer-model-picker"><ChatModelPicker model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} placement={isDocked ? "top" : "bottom"} realAI={realAI} models={models} defaultModelId={defaultModelId} modelsLoading={modelsLoading} providerCount={providerCount} onSetDefault={onSetDefaultModel} onRefreshModels={onRefreshModels} onError={onAIError} /></div>
        {isReplying ? <button type="button" className="inline-flex size-9 items-center justify-center rounded-full bg-send text-white enabled:hover:bg-send-hover" aria-label="Stop response" title="Stop response" onClick={onStop}><FiSquare className="size-3.5 fill-current" aria-hidden="true" /></button> : <button type="submit" disabled={!canSend} className="inline-flex size-9 items-center justify-center rounded-full bg-send text-white text-[21px] enabled:hover:bg-send-hover disabled:opacity-40" aria-label="Send message" title="Send message"><FiArrowUp aria-hidden="true" /></button>}
      </div>
      </div>
      <input ref={fileRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Choose attachments" onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
    </form>
    </>
  );
}
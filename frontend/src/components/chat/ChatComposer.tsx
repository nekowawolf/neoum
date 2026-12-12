"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AiOutlineFileAdd } from "react-icons/ai";
import { FiArrowUp, FiSquare } from "react-icons/fi";
import { RiCollapseDiagonalLine, RiExpandDiagonalLine } from "react-icons/ri";
import { toast } from "sonner";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatAttachmentRail from "@/components/chat/ChatAttachmentRail";
import ChatModelPicker from "@/components/chat/ChatModelPicker";
import ChatToolsMenu from "@/components/chat/ChatToolsMenu";
import type { ChatAttachment, ChatMessage, ThinkingLevel } from "@/types/chat";
import type { AIModel } from "@/lib/ai-api";
import { getPastedAttachments, isImageAttachment, MAX_ATTACHMENT_SIZE, MAX_CHAT_ATTACHMENTS, prepareAttachment } from "@/utils/attachments";
import { releaseAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";

/* Composer geometry (px) */
const CONTROL_SIZE = 36; // size-9: tools button, send button and the one-line row height
const TEXT_PAD_Y = 6; // vertical padding of the textarea; 24px line + 12px = 36px, so one line is centred on the buttons
const EXPAND_SLOT = 36; // space reserved on the right for the expand/collapse button in multiline mode
const DEFAULT_TOOLS_INSET = 10; // fallback when the "+" glyph cannot be measured
const ROW_SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;
const INSTANT = { duration: 0 } as const;

interface DraftAttachment extends ChatAttachment {
  preparing: boolean;
}

interface ComposerBox {
  multiline: boolean;
  textareaHeight: number;
  scrollable: boolean;
  /** True when this update switched between one-line and multiline layout: that switch is never animated. */
  instant: boolean;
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

/* Distance from the left edge of the tools slot to the visible left edge of the "+" glyph,
   so the first character/caret of a multiline message lines up exactly above the "+". */
function measureToolsInset(slot: HTMLElement | null) {
  const icon = slot?.querySelector("svg");
  if (!slot || !icon) return DEFAULT_TOOLS_INSET;
  const clamp = (value: number) => Math.min(Math.max(Math.round(value * 2) / 2, 0), 18);
  try {
    const slotLeft = slot.getBoundingClientRect().left;
    const iconRect = icon.getBoundingClientRect();
    const viewBox = icon.viewBox.baseVal;
    if (!iconRect.width || !viewBox?.width) return clamp(iconRect.left - slotLeft);
    const scale = iconRect.width / viewBox.width;
    const bounds = icon.getBBox();
    const computed = window.getComputedStyle(icon);
    const strokeBleed = computed.stroke !== "none" ? ((Number.parseFloat(computed.strokeWidth) || 0) * scale) / 2 : 0;
    return clamp(iconRect.left - slotLeft + (bounds.x - viewBox.x) * scale - strokeBleed);
  } catch {
    return DEFAULT_TOOLS_INSET;
  }
}

export default function ChatComposer({ onSend, isDocked, model, thinking, onModelChange, onThinkingChange, isReplying, onStop, existingAttachmentCount, realAI, models, defaultModelId, modelsLoading, providerCount, onSetDefaultModel, onRefreshModels, onAIError }: ChatComposerProps) {
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [box, setBox] = useState<ComposerBox>({ multiline: false, textareaHeight: CONTROL_SIZE, scrollable: false, instant: true });
  const [sizes, setSizes] = useState({ row: 0, controls: 0 });
  const [toolsInset, setToolsInset] = useState(DEFAULT_TOOLS_INSET);
  const jobs = useRef(new Map<string, { controller: AbortController; url?: string }>());
  const rowRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const measurerRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();
  const canSend = !isReplying && !attachments.some((file) => file.preparing) && (message.trim().length > 0 || attachments.length > 0);
  const rowHeight = box.multiline ? box.textareaHeight + CONTROL_SIZE : box.textareaHeight;

  function removeAttachment(id: string) {
    const job = jobs.current.get(id);
    job?.controller.abort();
    if (job?.url) URL.revokeObjectURL(job.url);
    jobs.current.delete(id);
    releaseAttachmentFile(id);
    setAttachments((current) => current.filter((file) => file.id !== id));
  }

  const selectFiles = useCallback((files: FileList | File[] | null) => {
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
    const isBlocked = () => Boolean(document.querySelector('dialog[open], [data-message-editor], .attachment-preview'));
    const reset = () => { depth = 0; setDragging(false); };
    function enter(event: DragEvent) {
      if (!isFileDrag(event) || isBlocked()) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    }
    function over(event: DragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = isBlocked() ? "none" : "copy";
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
      if (!isBlocked()) selectFiles(event.dataTransfer?.files ?? null);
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

  /* Track the row width and the controls width (model picker changes size) and where the "+" glyph sits.
     Width changes that don't come from the window (sidebar toggle, model name change) also re-measure the text. */
  useLayoutEffect(() => {
    const row = rowRef.current;
    const controls = controlsRef.current;
    if (!row || !controls) return;
    let lastRow = -1;
    let lastControls = -1;
    const sync = () => {
      const nextRow = row.clientWidth;
      const nextControls = controls.offsetWidth;
      if (nextRow === lastRow && nextControls === lastControls) return;
      lastRow = nextRow;
      lastControls = nextControls;
      setSizes({ row: nextRow, controls: nextControls });
      setToolsInset(measureToolsInset(toolsRef.current));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(row);
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  /* Decide one-line vs multiline and the textarea height.
     Wrapping is always measured in a hidden twin textarea at an explicit width, never in the real one:
     the real textarea changes width when the layout switches, which made the layout flip back and forth
     (and clip the text) around the wrap point. The one-line decision is made at the one-line width only,
     so it can no longer oscillate. */
  useLayoutEffect(() => {
    const row = rowRef.current;
    const controls = controlsRef.current;
    const textarea = textareaRef.current;
    const measurer = measurerRef.current;
    if (!row || !controls || !textarea || !measurer) return;
    const rowWidth = row.clientWidth;
    if (!rowWidth) return;

    const mobile = window.matchMedia("(max-width: 600px)").matches;
    const lineHeight = Number.parseFloat(window.getComputedStyle(textarea).lineHeight) || 24;
    const columnGap = Number.parseFloat(window.getComputedStyle(row).columnGap) || 0;
    const oneLineHeight = Math.max(Math.ceil(lineHeight) + TEXT_PAD_Y * 2, CONTROL_SIZE);

    const measure = (width: number) => {
      measurer.style.width = `${Math.max(width, 0)}px`;
      measurer.value = message;
      return measurer.scrollHeight;
    };

    const oneLineWidth = rowWidth - CONTROL_SIZE - controls.offsetWidth - columnGap * 2;
    const multiline = message.includes("\n") || measure(oneLineWidth) > oneLineHeight + 1;

    let textareaHeight = oneLineHeight;
    let scrollable = false;
    if (multiline) {
      const contentHeight = measure(rowWidth - toolsInset - EXPAND_SLOT);
      const maxHeight = composerExpanded ? mobile ? 210 : 280 : mobile ? 120 : 160;
      const minHeight = composerExpanded ? mobile ? 120 : 160 : oneLineHeight;
      textareaHeight = Math.min(Math.max(contentHeight, minHeight, oneLineHeight), maxHeight);
      scrollable = contentHeight > maxHeight;
    }

    setBox((current) => current.multiline === multiline && current.textareaHeight === textareaHeight && current.scrollable === scrollable
      ? current
      : { multiline, textareaHeight, scrollable, instant: current.multiline !== multiline });
    if (!multiline && composerExpanded) setComposerExpanded(false);
  }, [message, composerExpanded, toolsInset, sizes.row, sizes.controls]);

  /* Draft Submission & Local Attachment Selection */
  function submit() {
    if (!canSend) return;
    onSend({ id: crypto.randomUUID(), content: message.trim(), attachments: attachments.map(({ id, name, size, mimeType, previewUrl, previewWidth, previewHeight }) => ({ id, name, size, mimeType, previewUrl, previewWidth, previewHeight })), model, thinking });
    jobs.current.clear();
    setMessage("");
    setAttachments([]);
    setComposerExpanded(false);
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

      <label htmlFor="chat-message" className="sr-only">Message Neoum</label>

      {/* One animated box holds the text and the controls. Its height is the only thing that animates, and the
          controls sit in the bottom row of that same box, so they always move together with the textarea. */}
      <motion.div
        ref={rowRef}
        initial={false}
        animate={{ height: rowHeight }}
        transition={reduceMotion || box.instant ? INSTANT : ROW_SPRING}
        style={{ gridTemplateRows: box.multiline ? `minmax(0, 1fr) ${CONTROL_SIZE}px` : "minmax(0, 1fr)" }}
        className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)_auto] gap-x-2 mobile:grid-cols-[36px_minmax(0,1fr)_36px] mobile:gap-x-1.5"
      >
        {/* The textarea keeps its final height and is clipped by the animating box, so text never reflows or scrolls mid-animation */}
        <div className={`min-h-0 min-w-0 overflow-hidden ${box.multiline ? "col-span-3 col-start-1 row-start-1" : "col-start-2 row-start-1"}`}>
          <textarea
            ref={textareaRef}
            id="chat-message"
            name="message"
            placeholder="Message Neoum"
            value={message}
            rows={1}
            maxLength={20000}
            style={{
              height: box.textareaHeight,
              paddingTop: TEXT_PAD_Y,
              paddingBottom: TEXT_PAD_Y,
              paddingLeft: box.multiline ? toolsInset : 0,
              paddingRight: box.multiline ? EXPAND_SLOT : 0,
              overflowY: box.scrollable ? "auto" : "hidden",
            }}
            className="block w-full min-w-0 resize-none border-0 border-none outline-none focus-visible:![outline-style:none] focus-visible:![outline-width:3px] focus-visible:![outline-color:currentColor] bg-transparent text-[15px] leading-6 mobile:text-[16px] text-primary placeholder:text-muted"
            onChange={(event) => setMessage(event.target.value)}
            onPaste={(event) => {
              const files = getPastedAttachments(event.clipboardData);
              if (!files) return;
              event.preventDefault();
              selectFiles(files);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                event.preventDefault();
                submit();
              }
            }}
          />
        </div>

        {box.multiline && <button type="button" aria-label={composerExpanded ? "Collapse message composer" : "Expand message composer"} aria-pressed={composerExpanded} title={composerExpanded ? "Collapse composer" : "Expand composer"} onClick={() => setComposerExpanded((expanded) => !expanded)} className="z-10 col-span-3 col-start-1 row-start-1 mt-0.5 inline-flex size-8 items-center justify-center self-start justify-self-end rounded-full text-icon hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send">
          {composerExpanded ? <RiCollapseDiagonalLine aria-hidden="true" /> : <RiExpandDiagonalLine aria-hidden="true" />}
        </button>}

        <div ref={toolsRef} className={`z-10 flex size-9 items-center justify-center self-end ${box.multiline ? "col-start-1 row-start-2" : "col-start-1 row-start-1"}`}>
          <ChatToolsMenu placement={isDocked ? "top" : "bottom"} onUpload={() => fileRef.current?.click()} />
        </div>

        {/* Model Picker & Send Action */}
        <div ref={controlsRef} className={`z-10 flex min-w-0 items-center gap-1.5 self-end mobile:gap-1 ${box.multiline ? "col-start-3 row-start-2" : "col-start-3 row-start-1"}`}>
          <div className="composer-model-picker"><ChatModelPicker model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} placement={isDocked ? "top" : "bottom"} realAI={realAI} models={models} defaultModelId={defaultModelId} modelsLoading={modelsLoading} providerCount={providerCount} onSetDefault={onSetDefaultModel} onRefreshModels={onRefreshModels} onError={onAIError} /></div>
          {isReplying ? <button type="button" className="inline-flex size-9 items-center justify-center rounded-full bg-send text-white enabled:hover:bg-send-hover" aria-label="Stop response" title="Stop response" onClick={onStop}><FiSquare className="size-3.5 fill-current" aria-hidden="true" /></button> : <button type="submit" disabled={!canSend} className="inline-flex size-9 items-center justify-center rounded-full bg-send text-white text-[21px] enabled:hover:bg-send-hover disabled:opacity-40" aria-label="Send message" title="Send message"><FiArrowUp aria-hidden="true" /></button>}
        </div>
      </motion.div>

      {/* Hidden twin of the textarea, used only to measure how the text wraps at a given width */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 h-0 w-full overflow-hidden">
        <textarea
          ref={measurerRef}
          tabIndex={-1}
          readOnly
          rows={1}
          style={{ paddingTop: TEXT_PAD_Y, paddingBottom: TEXT_PAD_Y, paddingLeft: 0, paddingRight: 0 }}
          className="block resize-none border-0 text-[15px] leading-6 mobile:text-[16px]"
        />
      </div>

      <input ref={fileRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Choose attachments" onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
    </form>
    </>
  );
}
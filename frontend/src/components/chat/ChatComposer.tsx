"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiArrowUp, FiFile, FiX } from "react-icons/fi";
import { toast } from "sonner";
import ChatModelPicker from "@/components/chat/ChatModelPicker";
import ChatToolsMenu from "@/components/chat/ChatToolsMenu";
import type { ChatAttachment, ChatMessage, ThinkingLevel } from "@/types/chat";

interface ChatComposerProps {
  onSend: (message: ChatMessage) => void;
  isDocked: boolean;
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
  isReplying: boolean;
}

export default function ChatComposer({ onSend, isDocked, model, thinking, onModelChange, onThinkingChange, isReplying }: ChatComposerProps) {
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canSend = !isReplying && (message.trim().length > 0 || attachments.length > 0);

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
    onSend({ id: crypto.randomUUID(), content: message.trim(), attachments, model, thinking });
    setMessage("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    textareaRef.current?.focus();
  }

  function selectFiles(files: FileList | null) {
    if (!files) return;
    const selected = Array.from(files);
    if (selected.some((file) => file.size > 10 * 1024 * 1024)) {
      toast.error("Each attachment must be 10 MB or smaller.");
      return;
    }
    if (attachments.length + selected.length > 5) {
      toast.error("You can attach up to 5 files per message.");
      return;
    }
    setAttachments((current) => [...current, ...selected.map((file) => ({ id: crypto.randomUUID(), name: file.name, size: file.size }))]);
    toast.info("Files selected for this preview. File contents are not uploaded or saved.");
  }

  return (
    <form className="relative rounded-[30px] p-2.5 mobile:rounded-[26px] mobile:p-2 focus-within:border-divider bg-card border border-solid border-divider" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {/* Selected Attachments */}
      <AnimatePresence initial={false}>
      {attachments.length > 0 && (
        <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} aria-label="Selected attachments" className="overflow-hidden px-2 pb-2.5 flex flex-wrap gap-2">
          {attachments.map((file) => (
            <li key={file.id} className="bg-background border border-solid border-default flex max-w-full items-center gap-2 rounded-xl py-1.5 pr-1 pl-3 text-xs">
              <FiFile className="shrink-0" /><span className="max-w-40 truncate">{file.name}</span>
              <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-7 !text-sm" aria-label={`Remove ${file.name}`} onClick={() => setAttachments((current) => current.filter((item) => item.id !== file.id))}><FiX /></button>
            </li>
          ))}
        </motion.ul>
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

      {/* Demo Model Picker & Send Action */}
      <div className="flex min-w-0 items-center gap-1.5 mobile:col-start-3 mobile:justify-end mobile:gap-1">
        <div className="composer-model-picker"><ChatModelPicker model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} placement={isDocked ? "top" : "bottom"} /></div>
        <button type="submit" disabled={!canSend} className="inline-flex size-9 items-center justify-center rounded-full bg-send text-white text-[21px] enabled:hover:bg-send-hover disabled:opacity-40" aria-label="Send message" title="Send message"><FiArrowUp aria-hidden="true" /></button>
      </div>
      </div>
      <input ref={fileRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Choose attachments" onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
    </form>
  );
}
"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCopy, FiFile, FiX } from "react-icons/fi";
import { MdOutlineRefresh } from "react-icons/md";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import Logo from "@/components/Logo";
import { CHAT_MODELS, THINKING_OPTIONS } from "@/constants/models";
import type { ChatAttachment, ChatMessage } from "@/types/chat";

interface ChatMessageItemProps {
  message: ChatMessage;
  onEdit: (content: string, attachments: ChatAttachment[]) => void;
}

export default function ChatMessageItem({ message, onEdit }: ChatMessageItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [draftAttachments, setDraftAttachments] = useState(message.attachments);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const isAssistant = message.role === "assistant";

  /* Place the Caret After the Message Only When the Editor Opens */
  useLayoutEffect(() => {
    if (!editing || !textareaRef.current) return;
    const textarea = textareaRef.current;
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, [editing]);

  /* Inline Editor: Auto-Grow Within the Card and Preserve the Original on Cancel */
  useLayoutEffect(() => {
    if (!editing || !textareaRef.current) return;
    const textarea = textareaRef.current;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`;
  }, [editing, draft]);

  function closeEditor() {
    setEditing(false);
    requestAnimationFrame(() => editButtonRef.current?.focus());
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message.content);
      toast.success("Message copied.");
    } catch {
      toast.error("Message could not be copied. Please select and copy the text manually.");
    }
  }

  return (
    <motion.article initial={{ opacity: 0, y: reduceMotion ? 0 : 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }} className={isAssistant ? "assistant-message max-w-[95%]" : `user-message ml-auto ${editing ? "is-editing" : ""}`}>
      <h2 className="sr-only">{isAssistant ? "Neoum demo response" : "Your message"}</h2>
      {isAssistant && <div className="mb-3 flex items-center gap-2.5"><Logo className="size-6" /><span className="text-sm font-medium">Neoum</span><span className="shrink-0 border border-solid border-divider rounded-md px-[5px] py-[3px] text-muted text-[9px] leading-[1.3] whitespace-nowrap">Demo</span></div>}
      <div className={isAssistant ? "pl-1" : editing ? "overflow-hidden border border-solid border-divider rounded-[26px] bg-card px-3 pt-3.5 pb-3 focus-within:border-send" : "w-fit max-w-[90%] min-w-0 ml-auto bg-user-message sm:max-w-[80%] rounded-3xl px-5 py-3"}>
        {editing ? (
          <form onSubmit={(event) => { event.preventDefault(); if (!draft.trim() && !draftAttachments.length) return; onEdit(draft, draftAttachments); closeEditor(); }}>
            <label className="sr-only" htmlFor={`edit-${message.id}`}>Edit {isAssistant ? "AI" : "your"} message</label>
            <textarea ref={textareaRef} id={`edit-${message.id}`} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={20000} rows={1} className="block w-full min-w-0 min-h-8 max-h-60 resize-none border-0 border-none outline-none focus-visible:![outline-style:none] focus-visible:![outline-width:3px] focus-visible:![outline-color:currentColor] bg-transparent px-2 py-0.5 text-[15px] leading-[26px] overscroll-contain text-primary" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeEditor(); } }} />
            {draftAttachments.length > 0 && <ul aria-label="Edit attachments" className="max-h-[120px] mt-2 overflow-y-auto overscroll-contain px-1.5 flex flex-wrap gap-2">{draftAttachments.map((file) => <li key={file.id} className="bg-background flex min-w-0 max-w-full items-center gap-2 rounded-xl py-1 pr-1 pl-3 text-xs"><FiFile className="shrink-0" /><span className="truncate">{file.name}</span><button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-7 !text-sm" aria-label={`Remove ${file.name}`} onClick={() => setDraftAttachments((current) => current.filter((item) => item.id !== file.id))}><FiX /></button></li>)}</ul>}
            <div className="mt-2 flex items-center justify-end gap-2">
              <button type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40" onClick={closeEditor}>Cancel</button>
              <button type="submit" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 primary-action" disabled={!draft.trim() && draftAttachments.length === 0}>Send</button>
            </div>
          </form>
        ) : message.content && <p className="text-sm leading-7 whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-base">{isAssistant ? message.content.split(/(https:\/\/github\.com\/nekowawolf\/neoum)/g).map((part, index) => part === "https://github.com/nekowawolf/neoum" ? <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">{part}</a> : part) : message.content}</p>}
        {!editing && message.attachments.length > 0 && <ul aria-label="Attachment names" className="text-secondary mt-2 space-y-2 text-xs">{message.attachments.map((file) => <li key={file.id} className="flex items-center gap-2 [overflow-wrap:anywhere]"><FiFile className="shrink-0" />{file.name}</li>)}</ul>}
        {isAssistant && message.model && <p className="text-muted mt-3 text-xs">{CHAT_MODELS.find((model) => model.id === message.model)?.name || message.model}{message.thinking ? ` · ${THINKING_OPTIONS.find((option) => option.value === message.thinking)?.label || "Medium"} effort` : ""}</p>}
      </div>
      {!editing && <div className={`message-actions flex gap-1 ${isAssistant ? "mt-1 justify-start" : "justify-end"}`}>
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base" aria-label={isAssistant ? "Copy AI message" : "Copy your message"} title="Copy" disabled={!message.content} onClick={copyMessage}><FiCopy /></button>
        {isAssistant && <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-xl" aria-label="Retry AI response" title="Retry" onClick={() => toast.info("Retry is not available in this demo yet.")}><MdOutlineRefresh /></button>}
        {!isAssistant && <button ref={editButtonRef} type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base" aria-label="Edit your message" title="Edit" onClick={() => { setDraft(message.content); setDraftAttachments(message.attachments); setEditing(true); }}><VscEdit /></button>}
      </div>}
    </motion.article>
  );
}
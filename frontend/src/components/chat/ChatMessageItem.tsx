"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCopy } from "react-icons/fi";
import { MdOutlineRefresh } from "react-icons/md";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import Logo from "@/components/Logo";
import NeoumLoading from "@/components/ui/neoumloading";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatMessageEditor from "@/components/chat/ChatMessageEditor";
import { CHAT_MODELS, THINKING_OPTIONS } from "@/constants/models";
import type { ChatAttachment, ChatMessage } from "@/types/chat";
import ChatReplyText from "@/components/chat/ChatReplyText";

interface ChatMessageItemProps {
  message: ChatMessage;
  animateEntrance?: boolean;
  replyPhase?: "thinking" | "revealing";
  onEdit: (content: string, attachments: ChatAttachment[]) => void;
  onRetry: () => void;
  isReplying: boolean;
  otherAttachmentCount: number;
}

export default function ChatMessageItem({ message, animateEntrance = true, replyPhase, onEdit, onRetry, isReplying, otherAttachmentCount }: ChatMessageItemProps) {
  const [editing, setEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const isAssistant = message.role === "assistant";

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
    <motion.article aria-busy={Boolean(replyPhase)} data-reply-phase={replyPhase ?? "complete"} initial={animateEntrance && !isAssistant ? { opacity: 0, y: reduceMotion ? 0 : 24 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion || !animateEntrance ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }} className={isAssistant ? "assistant-message max-w-[95%]" : `user-message ml-auto ${editing ? "is-editing" : ""}`}>
      <h2 className="sr-only">{isAssistant ? "Neoum demo response" : "Your message"}</h2>
      {isAssistant && <div className="mb-3 flex h-6 items-center gap-2.5">{replyPhase ? <><NeoumLoading size={24} label="Neoum is thinking" /><span className="thinking-label text-sm">Thinking</span></> : <><Logo className="size-6" /><span className="text-sm font-medium">Neoum</span><span className="shrink-0 border border-solid border-divider rounded-md px-[5px] py-[3px] text-muted text-[9px] leading-[1.3] whitespace-nowrap">Demo</span></>}</div>}
      {replyPhase !== "thinking" && (isAssistant || editing || message.content) && <div className={isAssistant ? "pl-1" : editing ? "w-full min-w-0" : "w-fit max-w-[90%] min-w-0 ml-auto bg-user-message sm:max-w-[80%] rounded-3xl px-5 py-3"}>
        {editing ? (
          <ChatMessageEditor message={message} otherAttachmentCount={otherAttachmentCount} onSave={(content, attachments) => { onEdit(content, attachments); closeEditor(); }} onCancel={closeEditor} />
        ) : message.content && (isAssistant ? <ChatReplyText content={message.content} revealing={replyPhase === "revealing"} /> : <p className="text-sm leading-7 whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-base">{message.content}</p>)}
        {isAssistant && message.stopped && <p className="mt-3 text-sm text-secondary" role="status">You stopped this response.</p>}
        {isAssistant && message.model && !replyPhase && <p className="text-muted mt-3 text-xs">{CHAT_MODELS.find((model) => model.id === message.model)?.name || message.model}{message.thinking ? ` · ${THINKING_OPTIONS.find((option) => option.value === message.thinking)?.label || "Medium"} effort` : ""}</p>}
      </div>}
      {!editing && message.attachments.length > 0 && <ul aria-label="Message attachments" className={`mt-2 flex min-w-0 flex-wrap items-start gap-2.5 ${isAssistant ? "" : "justify-end"}`}>{message.attachments.map((file) => <li key={file.id} className="flex min-w-0 max-w-full"><ChatAttachmentCard file={file} sent /></li>)}</ul>}
      {!editing && !replyPhase && <div className={`message-actions flex gap-1 ${isAssistant ? "mt-1 justify-start" : "justify-end"}`}>
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base" aria-label={isAssistant ? "Copy AI message" : "Copy your message"} title="Copy" disabled={!message.content} onClick={copyMessage}><FiCopy /></button>
        {isAssistant && <button type="button" disabled={isReplying} className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-xl disabled:opacity-40" aria-label="Retry AI response" title="Retry" onClick={onRetry}><MdOutlineRefresh /></button>}
        {!isAssistant && <button ref={editButtonRef} type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base" aria-label="Edit your message" title="Edit" onClick={() => setEditing(true)}><VscEdit /></button>}
      </div>}
    </motion.article>
  );
}
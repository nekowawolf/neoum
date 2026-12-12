"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCopy } from "react-icons/fi";
import { MdOutlineRefresh } from "react-icons/md";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatMessageEditor from "@/components/chat/ChatMessageEditor";
import { CHAT_MODELS, THINKING_OPTIONS } from "@/constants/models";
import type { ChatAttachment, ChatMessage } from "@/types/chat";
import ChatReplyText from "@/components/chat/ChatReplyText";
import ChatReasoning from "@/components/chat/ChatReasoning";
import ChatPermissionCard from "@/components/chat/ChatPermissionCard";
import ChatSecureInputCard from "@/components/chat/ChatSecureInputCard";
import { isRealAIEnabled } from "@/lib/ai-api";
import { effortLabel } from "@/lib/ai-options";
import { isImageAttachment } from "@/utils/attachments";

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
  const isDemo = !isRealAIEnabled();
  const hasFileAttachments = message.attachments.some((file) => !isImageAttachment(file));
  const attachments = !editing && message.attachments.length > 0 && (!isAssistant || !replyPhase) && <ul aria-label="Message attachments" className={`flex min-w-0 flex-wrap items-start gap-2.5 ${isAssistant ? message.content || message.stopped ? "mt-3" : "" : `${message.content ? "mb-2" : ""} justify-end`}`}>{message.attachments.map((file) => <li key={file.id} className="flex min-w-0 max-w-full"><ChatAttachmentCard file={file} sent compact={hasFileAttachments} /></li>)}</ul>;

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
      <h2 className="sr-only">{isAssistant ? "Neoum response" : "Your message"}</h2>
      {isAssistant && <ChatReasoning reasoning={message.reasoning} elapsedMs={message.elapsedMs} startedAt={message.startedAt} pending={Boolean(replyPhase)} thinking={replyPhase === "thinking"} demo={isDemo} error={message.error} />}
      {!isAssistant && attachments}
      {replyPhase !== "thinking" && (isAssistant || editing || message.content) && <div className={isAssistant ? "pl-1" : editing ? "w-full min-w-0" : "w-fit max-w-[90%] min-w-0 ml-auto bg-user-message sm:max-w-[80%] rounded-3xl px-5 py-3"}>
        {editing ? (
          <ChatMessageEditor message={message} otherAttachmentCount={otherAttachmentCount} onSave={(content, attachments) => { onEdit(content, attachments); closeEditor(); }} onCancel={closeEditor} />
        ) : message.content && (isAssistant ? message.error ? <p role="alert" className="text-sm leading-7 whitespace-pre-wrap text-secondary [overflow-wrap:anywhere]">{message.content}</p> : <ChatReplyText content={message.content} revealing={isDemo && replyPhase === "revealing"} streaming={Boolean(replyPhase) && !isDemo} /> : <p className="text-sm leading-7 whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-base">{message.content}</p>)}
        {isAssistant && message.permissions?.map(permission => <ChatPermissionCard key={permission.id} permission={permission} />)}
        {isAssistant && message.secureInputs?.map(request => <ChatSecureInputCard key={request.id} request={request} />)}
        {isAssistant && message.stopped && <p className="mt-3 text-sm text-secondary" role="status">You stopped this response.</p>}
        {isAssistant && attachments}
        {isAssistant && message.model && !replyPhase && <p className="text-muted mt-3 text-xs">{CHAT_MODELS.find((model) => model.id === message.model)?.name || message.model.split(":").slice(1).join(":") || message.model}{message.thinking ? ` · ${isDemo ? THINKING_OPTIONS.find((option) => option.value === message.thinking)?.label || message.thinking : effortLabel(message.thinking)} effort` : ""}</p>}
      </div>}
      {!editing && !replyPhase && <div className={`message-actions flex gap-1 ${isAssistant ? "mt-1 justify-start" : "justify-end"}`}>
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base" aria-label={isAssistant ? "Copy AI message" : "Copy your message"} title="Copy" disabled={!message.content} onClick={copyMessage}><FiCopy /></button>
        {isAssistant && <button type="button" disabled={isReplying} className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-xl disabled:opacity-40" aria-label="Retry AI response" title="Retry" onClick={onRetry}><MdOutlineRefresh /></button>}
        {!isAssistant && <button ref={editButtonRef} type="button" disabled={isReplying} className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-9 !text-base disabled:opacity-40" aria-label="Edit your message" title="Edit" onClick={() => setEditing(true)}><VscEdit /></button>}
      </div>}
    </motion.article>
  );
}
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { normalizeThinking } from "@/constants/models";
import { isStoredImagePreview } from "@/utils/attachments";
import { releaseAttachmentFile } from "@/utils/attachmentFiles";
import { getReplyRevealDuration, REPLY_THINKING_MS } from "@/utils/replay";
import type { ChatAttachment, ChatMessage, Conversation } from "@/types/chat";

const STORAGE_KEY = "neoum-conversations";
const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Conversation;
  return typeof item.id === "string" && typeof item.title === "string" && Number.isFinite(item.updatedAt) && (item.pinned === undefined || typeof item.pinned === "boolean") && Array.isArray(item.messages) && item.messages.every((message) =>
    message && typeof message.id === "string" && typeof message.content === "string" &&
    (message.role === undefined || message.role === "user" || message.role === "assistant") &&
    (message.model === undefined || typeof message.model === "string") &&
    (message.thinking === undefined || ["light", "medium", "high", "max", "off", "standard", "extended"].includes(message.thinking)) &&
    (message.deepThink === undefined || typeof message.deepThink === "boolean") &&
    (message.search === undefined || typeof message.search === "boolean") &&
    (message.stopped === undefined || typeof message.stopped === "boolean") &&
    Array.isArray(message.attachments) && message.attachments.every((file) =>
      file && typeof file.id === "string" && typeof file.name === "string" && Number.isFinite(file.size) && file.size >= 0 &&
      (file.mimeType === undefined || typeof file.mimeType === "string") &&
      (file.previewUrl === undefined || isStoredImagePreview(file.previewUrl)) &&
      (file.previewWidth === undefined || (Number.isFinite(file.previewWidth) && file.previewWidth > 0)) &&
      (file.previewHeight === undefined || (Number.isFinite(file.previewHeight) && file.previewHeight > 0))),
  );
}

function readConversations(): Conversation[] {
  if (typeof window === "undefined") return [];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter(isConversation).map((chat) => ({ ...chat, messages: chat.messages.map((message) => ({ ...message, ...(message.thinking ? { thinking: normalizeThinking(message.thinking) } : {}) })) })) : [];
  } catch {
    return [];
  }
}

export function useConversations() {
  // Stored history is revealed only after the server markup has hydrated.
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const [conversations, setConversations] = useState<Conversation[]>(readConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [replyStages, setReplyStages] = useState<Record<string, { messageId: string; phase: "thinking" | "revealing" }>>({});
  const replyTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const runningReplies = useRef(new Map<string, { reply: ChatMessage; startedAt?: number }>());

  /* Cancel Demo Responses When the Workspace Unmounts */
  useEffect(() => {
    const timers = replyTimers.current;
    const running = runningReplies.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
      running.clear();
    };
  }, []);

  /* Local Conversation Storage */
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      toast.error("Chat history could not be saved on this device.", { id: "chat-storage" });
    }
  }, [conversations, hydrated]);

  function addMessage(message: ChatMessage) {
    const id = activeId || crypto.randomUUID();
    if (replyTimers.current.has(id)) return;
    setConversations((current) => {
      const existing = current.find((chat) => chat.id === id);
      const conversation: Conversation = {
        id,
        title: existing?.title || message.content.slice(0, 60) || message.attachments[0]?.name || "New conversation",
        updatedAt: Date.now(),
        pinned: existing?.pinned,
        messages: [...(existing?.messages || []), { ...message, role: "user" }],
      };
      return [conversation, ...current.filter((chat) => chat.id !== id)];
    });
    setActiveId(id);
    startReply(id, message);
  }

  function finishReply(id: string) {
    clearTimeout(replyTimers.current.get(id));
    replyTimers.current.delete(id);
    runningReplies.current.delete(id);
    setReplyStages((current) => { const next = { ...current }; delete next[id]; return next; });
    setPendingIds((current) => current.filter((pendingId) => pendingId !== id));
  }

  function startReply(id: string, message: ChatMessage, replyId = crypto.randomUUID()) {
    const reply: ChatMessage = {
      id: replyId,
      role: "assistant",
      content: "You're exploring the Neoum demo. To use Neoum locally with your preferred AI provider, visit https://github.com/nekowawolf/neoum and follow the setup instructions in the README.md",
      attachments: [],
      model: message.model,
      thinking: message.thinking,
    };
    runningReplies.current.set(id, { reply });
    setReplyStages((current) => ({ ...current, [id]: { messageId: replyId, phase: "thinking" } }));

    /* Brief Local Thinking Phase, Never an External AI Request */
    setPendingIds((current) => [...current, id]);
    replyTimers.current.set(id, setTimeout(() => {
      runningReplies.current.set(id, { reply, startedAt: Date.now() });
      setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, updatedAt: Date.now(), messages: chat.messages.some((message) => message.id === replyId) ? chat.messages.map((message) => message.id === replyId ? reply : message) : [...chat.messages, reply] } : chat));
      setReplyStages((current) => ({ ...current, [id]: { messageId: replyId, phase: "revealing" } }));
      replyTimers.current.set(id, setTimeout(() => finishReply(id), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : getReplyRevealDuration(reply.content) + 150));
    }, REPLY_THINKING_MS));
  }

  function stopResponse() {
    if (!activeId) return;
    const running = runningReplies.current.get(activeId);
    if (!running) return;
    // Keep only the already-revealed portion, never reveal the rest on cancellation.
    const progress = running.startedAt ? Math.min(1, (Date.now() - running.startedAt) / getReplyRevealDuration(running.reply.content)) : 0;
    const stopped = { ...running.reply, content: running.reply.content.slice(0, Math.floor(running.reply.content.length * progress)).trimEnd(), stopped: true };
    finishReply(activeId);
    setConversations((current) => current.map((chat) => chat.id === activeId ? { ...chat, updatedAt: Date.now(), messages: chat.messages.some((message) => message.id === stopped.id) ? chat.messages.map((message) => message.id === stopped.id ? stopped : message) : [...chat.messages, stopped] } : chat));
  }

  function retryResponse(messageId: string) {
    if (!activeId || runningReplies.current.has(activeId)) return;
    const chat = conversations.find((item) => item.id === activeId);
    const index = chat?.messages.findIndex((message) => message.id === messageId) ?? -1;
    const original = chat?.messages[index];
    if (!chat || !original || original.role !== "assistant") return;
    const prompt = chat.messages.slice(0, index).reverse().find((message) => message.role !== "assistant");
    if (!prompt) return;
    setConversations((current) => current.map((item) => item.id === activeId ? { ...item, messages: item.messages.map((message) => message.id === messageId ? { ...message, content: "", stopped: undefined } : message) } : item));
    startReply(activeId, { ...prompt, model: original.model, thinking: original.thinking }, messageId);
  }

  function deleteConversation(id: string) {
    conversations.find((chat) => chat.id === id)?.messages.forEach((message) => message.attachments.forEach((file) => releaseAttachmentFile(file.id)));
    finishReply(id);
    setConversations((current) => current.filter((chat) => chat.id !== id));
    if (activeId === id) setActiveId(null);
    toast.success("Conversation deleted.");
  }

  /* Local History Actions Preserve Messages and Pending Replies */
  function deleteAllConversations() {
    conversations.forEach((chat) => chat.messages.forEach((message) => message.attachments.forEach((file) => releaseAttachmentFile(file.id))));
    replyTimers.current.forEach(clearTimeout);
    replyTimers.current.clear();
    runningReplies.current.clear();
    setPendingIds([]);
    setReplyStages({});
    setConversations([]);
    setActiveId(null);
    toast.success("All chats deleted.");
  }

  function renameConversation(id: string, title: string) {
    const trimmed = title.trim();
    if (!trimmed || title.length > 50) return;
    setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, title: trimmed } : chat));
  }

  function togglePinConversation(id: string) {
    setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, pinned: !chat.pinned } : chat));
  }

  function editMessage(conversationId: string, messageId: string, content: string, attachments: ChatAttachment[]) {
    const keptIds = new Set(attachments.map((file) => file.id));
    conversations.find((chat) => chat.id === conversationId)?.messages.find((message) => message.id === messageId)?.attachments.forEach((file) => {
      if (!keptIds.has(file.id)) releaseAttachmentFile(file.id);
    });
    setConversations((current) => current.map((chat) => chat.id === conversationId ? {
      ...chat,
      messages: chat.messages.map((message) => message.id === messageId ? { ...message, content: content.trim(), attachments } : message),
    } : chat));
  }

  const sortedConversations = hydrated ? [...conversations].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt) : [];

  return { conversations: sortedConversations, activeId, setActiveId, addMessage, stopResponse, retryResponse, deleteConversation, deleteAllConversations, renameConversation, togglePinConversation, editMessage, replyStage: activeId ? replyStages[activeId] : undefined, isReplying: activeId !== null && pendingIds.includes(activeId), activeChat: conversations.find((chat) => chat.id === activeId) };
}
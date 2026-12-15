"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { normalizeThinking } from "@/constants/models";
import { isStoredImagePreview } from "@/utils/attachments";
import { releaseAttachmentFile } from "@/utils/attachmentFiles";
import { getReplyRevealDuration, REPLY_THINKING_MS } from "@/utils/replay";
import type { ChatAttachment, ChatMessage, ChatPermission, ChatSecureInput, Conversation } from "@/types/chat";
import { aiApi, isRealAIEnabled, readSseEvent } from "@/lib/ai-api";
import { useReloadState } from "@/hooks/useReloadState";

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
    (message.reasoning === undefined || typeof message.reasoning === "string") &&
    (message.elapsedMs == null || (Number.isFinite(message.elapsedMs) && message.elapsedMs >= 0)) &&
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
  const realAI = isRealAIEnabled();
  // Stored history is revealed only after the server markup has hydrated.
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const [conversations, setConversations] = useState<Conversation[]>(() => realAI ? [] : readConversations());
  const [selectedId, setActiveId] = useReloadState<string | null>(`neoum-active-chat-${realAI ? "remote" : "local"}`, null, (value): value is string | null => value === null || typeof value === "string");
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [replyStages, setReplyStages] = useState<Record<string, { messageId: string; phase: "thinking" | "revealing" }>>({});
  const replyTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const runningReplies = useRef(new Map<string, { reply: ChatMessage; startedAt?: number }>());
  const remoteControllers = useRef(new Map<string, AbortController>());
  const [historyLoading, setHistoryLoading] = useState(realAI);
  const activeId = !historyLoading && conversations.some((chat) => chat.id === selectedId) ? selectedId : null;

  /* Load Remote History and Cancel Pending Replies When the Workspace Unmounts */
  useEffect(() => {
    if (!realAI) return;
    let alive = true;
    aiApi.listConversations().then((saved) => {
      if (alive) setConversations(saved);
    }).catch((error: unknown) => {
      if (alive) toast.error(error instanceof Error ? error.message : "Chat history could not be loaded.", { id: "chat-storage" });
    }).finally(() => { if (alive) setHistoryLoading(false); });
    return () => { alive = false; };
  }, [realAI]);

  useEffect(() => {
    const timers = replyTimers.current;
    const running = runningReplies.current;
    const controllers = remoteControllers.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
      running.clear();
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, []);

  /* Local Conversation Storage */
  useEffect(() => {
    if (!hydrated || realAI) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      toast.error("Chat history could not be saved on this device.", { id: "chat-storage" });
    }
  }, [conversations, hydrated, realAI]);

  function addMessage(message: ChatMessage) {
    const id = activeId || crypto.randomUUID();
    if (runningReplies.current.has(id)) return;
    setConversations((current) => {
      const existing = current.find((chat) => chat.id === id);
      const conversation: Conversation = {
        id,
        title: existing?.title || (realAI ? "New chat" : "Neoum Demo Conversation"),
        updatedAt: Date.now(),
        pinned: existing?.pinned,
        messages: [...(existing?.messages || []), { ...message, role: "user", createdAt: message.createdAt ?? new Date().toISOString() }],
      };
      return [conversation, ...current.filter((chat) => chat.id !== id)];
    });
    setActiveId(id);
    if (realAI) {
      startRemoteReply(id, message, crypto.randomUUID(), message.id);
      return;
    }
    startReply(id, message);
  }

  function finishReply(id: string) {
    const running = runningReplies.current.get(id);
    if (running?.reply.startedAt) {
      const completed = { ...running.reply, elapsedMs: running.reply.elapsedMs ?? Math.max(0, Date.now() - running.reply.startedAt) };
      setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, messages: chat.messages.map((message) => message.id === completed.id ? completed : message) } : chat));
    }
    clearTimeout(replyTimers.current.get(id));
    replyTimers.current.delete(id);
    runningReplies.current.delete(id);
    remoteControllers.current.delete(id);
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
      startedAt: Date.now(),
    };
    runningReplies.current.set(id, { reply });
    setReplyStages((current) => ({ ...current, [id]: { messageId: replyId, phase: "thinking" } }));

    /* Brief Local Thinking Phase, Never an External AI Request */
    setPendingIds((current) => [...current, id]);
    replyTimers.current.set(id, setTimeout(() => {
      runningReplies.current.set(id, { reply, startedAt: Date.now() });
      setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, updatedAt: Date.now(), messages: chat.messages.some((item) => item.id === replyId) ? chat.messages.map((item) => item.id === replyId ? reply : item) : chat.messages.flatMap((item) => item.id === message.id ? [item, reply] : [item]) } : chat));
      setReplyStages((current) => ({ ...current, [id]: { messageId: replyId, phase: "revealing" } }));
      replyTimers.current.set(id, setTimeout(() => finishReply(id), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : getReplyRevealDuration(reply.content) + 150));
    }, REPLY_THINKING_MS));
  }

  function stopResponse() {
    if (!activeId) return;
    const running = runningReplies.current.get(activeId);
    if (!running) return;
    const remoteController = remoteControllers.current.get(activeId);
    if (remoteController) {
      const permissions = running.reply.permissions?.map(permission => {
        if (permission.status !== "pending") return permission;
        void aiApi.decidePermission(permission.id, "rejected").catch(() => { /* Stream cancellation also invalidates pending requests. */ });
        return { ...permission, status: "cancelled" as const };
      });
      const stopped = { ...running.reply, permissions, stopped: true, elapsedMs: running.reply.startedAt ? Math.max(0, Date.now() - running.reply.startedAt) : undefined };
      remoteController.abort();
      finishReply(activeId);
      setConversations((current) => current.map((chat) => chat.id === activeId ? {
        ...chat,
        updatedAt: Date.now(),
        messages: chat.messages.map((message) => message.id === stopped.id ? stopped : message),
      } : chat));
      return;
    }
    // Keep only the already-revealed portion, never reveal the rest on cancellation.
    const progress = running.startedAt ? Math.min(1, (Date.now() - running.startedAt) / getReplyRevealDuration(running.reply.content)) : 0;
    const stopped = { ...running.reply, content: running.reply.content.slice(0, Math.floor(running.reply.content.length * progress)).trimEnd(), stopped: true, elapsedMs: running.reply.startedAt ? Math.max(0, Date.now() - running.reply.startedAt) : undefined };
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
    if (realAI) {
      const retry = { ...prompt, model: original.model || prompt.model };
      startRemoteReply(activeId, retry, messageId, prompt.id);
      return;
    }
    setConversations((current) => current.map((item) => item.id === activeId ? { ...item, messages: item.messages.map((message) => message.id === messageId ? { ...message, content: "", stopped: undefined } : message) } : item));
    startReply(activeId, { ...prompt, model: original.model, thinking: original.thinking }, messageId);
  }

  function deleteConversation(id: string) {
    if (realAI) {
      remoteControllers.current.get(id)?.abort();
      finishReply(id);
      void aiApi.deleteConversation(id).then(() => {
        conversations.find((chat) => chat.id === id)?.messages.forEach((message) => message.attachments.forEach((file) => releaseAttachmentFile(file.id)));
        setConversations((current) => current.filter((chat) => chat.id !== id));
        setActiveId((current) => current === id ? null : current);
        toast.success("Conversation deleted.");
      }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Conversation could not be deleted."));
      return;
    }
    conversations.find((chat) => chat.id === id)?.messages.forEach((message) => message.attachments.forEach((file) => releaseAttachmentFile(file.id)));
    finishReply(id);
    setConversations((current) => current.filter((chat) => chat.id !== id));
    if (activeId === id) setActiveId(null);
    toast.success("Conversation deleted.");
  }

  /* Local History Actions Preserve Messages and Pending Replies */
  function deleteAllConversations() {
    if (realAI) {
      void aiApi.deleteAllConversations().then(() => {
        conversations.forEach((chat) => chat.messages.forEach((message) => message.attachments.forEach((file) => releaseAttachmentFile(file.id))));
        replyTimers.current.forEach(clearTimeout);
        replyTimers.current.clear();
        remoteControllers.current.forEach((controller) => controller.abort());
        remoteControllers.current.clear();
        runningReplies.current.clear();
        setPendingIds([]);
        setReplyStages({});
        setConversations([]);
        setActiveId(null);
        toast.success("All chats deleted.");
      }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Chats could not be deleted."));
      return;
    }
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
    if (realAI) {
      void aiApi.updateConversation(id, { title: trimmed }).then((conversation) => {
        setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, title: conversation.title } : chat));
      }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Conversation could not be renamed."));
      return;
    }
    setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, title: trimmed } : chat));
  }

  function togglePinConversation(id: string) {
    if (realAI) {
      const pinned = !conversations.find((chat) => chat.id === id)?.pinned;
      void aiApi.updateConversation(id, { pinned }).then((conversation) => {
        setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, pinned: conversation.pinned } : chat));
      }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Conversation could not be updated."));
      return;
    }
    setConversations((current) => current.map((chat) => chat.id === id ? { ...chat, pinned: !chat.pinned } : chat));
  }

  function editMessage(conversationId: string, messageId: string, content: string, attachments: ChatAttachment[], model: string, thinking: ChatMessage["thinking"]) {
    if (runningReplies.current.has(conversationId)) return;
    const chat = conversations.find((item) => item.id === conversationId);
    const index = chat?.messages.findIndex((message) => message.id === messageId) ?? -1;
    const original = chat?.messages[index];
    if (!chat || !original || original.role === "assistant" || (!content.trim() && !attachments.length)) return;
    const prompt = { ...original, content: content.trim(), attachments, model, thinking };
    const keptIds = new Set(attachments.map((file) => file.id));
    conversations.find((chat) => chat.id === conversationId)?.messages.find((message) => message.id === messageId)?.attachments.forEach((file) => {
      if (!keptIds.has(file.id)) releaseAttachmentFile(file.id);
    });
    setConversations((current) => current.map((chat) => chat.id === conversationId ? {
      ...chat,
      messages: chat.messages.flatMap((message, index, messages) => {
        if (message.id === messageId) return [prompt];
        if (message.role === "assistant" && index > messages.findIndex((item) => item.id === messageId)) {
          const nextUser = messages.findIndex((item, nextIndex) => nextIndex > messages.findIndex((entry) => entry.id === messageId) && item.role === "user");
          if (nextUser === -1 || index < nextUser) return [];
        }
        return [message];
      }),
    } : chat));
    if (realAI) {
      startRemoteReply(conversationId, prompt, crypto.randomUUID(), messageId, async (signal) => {
        await aiApi.editMessage(conversationId, messageId, prompt.content, prompt.attachments.map((file) => file.id), signal);
      });
      return;
    }
    startReply(conversationId, prompt);
  }

  function startRemoteReply(conversationId: string, prompt: ChatMessage, assistantId: string, userMessageId: string, prepare?: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    const reply: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      attachments: [],
      model: prompt.model,
      thinking: prompt.thinking,
      reasoning: "",
      startedAt: Date.now(),
    };
    const request = { conversationId, userMessageId, assistantMessageId: assistantId, content: prompt.content.trim(), attachmentIds: prompt.attachments.map((file) => file.id), modelId: prompt.model || "", reasoningEffort: prompt.thinking || "" };
    remoteControllers.current.get(conversationId)?.abort();
    remoteControllers.current.set(conversationId, controller);
    runningReplies.current.set(conversationId, { reply, startedAt: Date.now() });
    setPendingIds((current) => current.includes(conversationId) ? current : [...current, conversationId]);
    setReplyStages((current) => ({ ...current, [conversationId]: { messageId: assistantId, phase: "thinking" } }));
    setConversations((current) => current.map((chat) => chat.id === conversationId ? {
      ...chat,
      messages: chat.messages.some((message) => message.id === assistantId)
        ? chat.messages.map((message) => message.id === assistantId ? reply : message)
        : chat.messages.flatMap((message) => message.id === userMessageId ? [message, reply] : [message]),
    } : chat));

    void (async () => {
      try {
        if (!prompt.model && prompt.attachments.length > 0) {
          throw new Error("Connect an AI provider in Settings to start chatting.");
        }
        for (const file of prompt.attachments) {
          controller.signal.throwIfAborted();
          await aiApi.uploadAttachment(file, controller.signal);
          setConversations((current) => current.map((chat) => chat.id === conversationId ? {
            ...chat, messages: chat.messages.map((message) => message.id === userMessageId ? {
              ...message, attachments: message.attachments.map((attachment) => attachment.id === file.id ? { ...attachment, stored: true } : attachment),
            } : message),
          } : chat));
        }
        await prepare?.(controller.signal);
        controller.signal.throwIfAborted();
        const response = await aiApi.sendMessage(request, controller.signal);
        controller.signal.throwIfAborted();
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { detail?: unknown } | null;
          throw new Error(typeof body?.detail === "string" ? body.detail : `The Neoum backend returned HTTP ${response.status}.`);
        }
        if (!response.body) throw new Error("The Neoum backend did not return a chat stream.");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let failed = false;
        let titleRequested = false;

        const requestTitle = () => {
          const originalChat = conversations.find((chat) => chat.id === conversationId);
          const isPlaceholder = (title: string) => title === "New chat" || title === "New conversation";
          if (titleRequested || failed || reply.stopped || (!reply.content.trim() && !reply.attachments.length) || (originalChat && !isPlaceholder(originalChat.title))) return;
          titleRequested = true;
          void aiApi.generateTitle(conversationId, request.modelId).then(({ title }) => {
            setConversations((current) => current.map((chat) => chat.id === conversationId && isPlaceholder(chat.title) ? { ...chat, title } : chat));
          }).catch(() => { /* Title generation must never interrupt a chat response. */ });
        };

        const applyEvent = (event: ReturnType<typeof readSseEvent>) => {
          if (!event) return;
          if ((event.type === "secure_input_request" || event.type === "secure_input_result") && event.secureInput && typeof event.secureInput === "object") {
            const input = event.secureInput as ChatSecureInput;
            if (typeof input.id !== "string" || typeof input.name !== "string" || typeof input.host !== "string" || typeof input.url !== "string" || typeof input.username !== "string" || typeof input.needsSecret !== "boolean" || !["bearer", "basic", "form"].includes(input.mode) || !["pending", "saved", "cancelled", "expired"].includes(input.status) || !Number.isFinite(input.expiresAt)) return;
            reply.secureInputs = [...(reply.secureInputs ?? []).filter(item => item.id !== input.id), input];
            setConversations(current => current.map(chat => chat.id === conversationId ? { ...chat, messages: chat.messages.map(message => message.id === assistantId ? { ...reply } : message) } : chat));
            setReplyStages(current => ({ ...current, [conversationId]: { messageId: assistantId, phase: "revealing" } }));
            if (input.status === "saved") window.dispatchEvent(new Event("neoum:secure-store-updated"));
          } else if ((event.type === "permission_request" || event.type === "permission_result") && event.permission && typeof event.permission === "object") {
            const permission = event.permission as ChatPermission;
            if (typeof permission.id !== "string" || typeof permission.command !== "string" || typeof permission.connectionName !== "string" || typeof permission.reason !== "string" || !Number.isFinite(permission.expiresAt) || !["pending", "approved", "rejected", "expired", "cancelled"].includes(permission.status)) return;
            reply.permissions = [...(reply.permissions ?? []).filter(item => item.id !== permission.id), permission];
            if (event.type === "permission_request") reply.reasoning = `${reply.reasoning || ""}\n\nWaiting for approval…\n\n`;
            setConversations(current => current.map(chat => chat.id === conversationId ? { ...chat, messages: chat.messages.map(message => message.id === assistantId ? { ...reply } : message) } : chat));
            setReplyStages(current => ({ ...current, [conversationId]: { messageId: assistantId, phase: "revealing" } }));
          } else if (event.type === "attachment" && event.attachment && typeof event.attachment === "object") {
            const attachment = event.attachment as ChatAttachment;
            if (typeof attachment.id !== "string" || typeof attachment.name !== "string" || !Number.isFinite(attachment.size) || attachment.size < 0) return;
            reply.attachments = [...reply.attachments.filter((file) => file.id !== attachment.id), { ...attachment, stored: true }];
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat, messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
            setReplyStages((current) => ({ ...current, [conversationId]: { messageId: assistantId, phase: "revealing" } }));
            window.dispatchEvent(new Event("neoum:library-updated"));
          } else if (event.type === "library_updated") {
            window.dispatchEvent(new Event("neoum:library-updated"));
          } else if (event.type === "replace" && typeof event.text === "string") {
            reply.content = event.text;
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat, messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
          } else if ((event.type === "delta" || event.type === "reasoning") && typeof event.text === "string") {
            if (event.type === "reasoning") reply.reasoning = (reply.reasoning || "") + event.text;
            else {
              reply.content += event.text;
              setReplyStages((current) => ({ ...current, [conversationId]: { messageId: assistantId, phase: "revealing" } }));
            }
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat,
              updatedAt: Date.now(),
              messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
            runningReplies.current.set(conversationId, { reply, startedAt: reply.startedAt });
          } else if (event.type === "compacting") {
            reply.reasoning = `${reply.reasoning || ""}\n\nSummarizing earlier messages to keep this chat going…\n\n`;
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat,
              messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
            setReplyStages((current) => ({ ...current, [conversationId]: { messageId: assistantId, phase: "revealing" } }));
            runningReplies.current.set(conversationId, { reply, startedAt: reply.startedAt });
          } else if (event.type === "tool" && event.status === "running" && typeof event.name === "string") {
            const toolLabels: Record<string, string> = { secure_store_access: "Accessing a service securely", create_file: "Creating a file", save_library_link: "Saving a source to Library", download_library_file: "Downloading a source to Library", list_library_items: "Checking Library", create_remote_file: "Creating a new remote file", list_remote_connections: "Listing SSH connections", test_remote_connection: "Testing SSH connectivity", run_remote_command: "Running a remote SSH command" };
            reply.reasoning = `${reply.reasoning || ""}\n\n${toolLabels[event.name] || "Using a remote tool"}…\n\n`;
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat,
              messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
            runningReplies.current.set(conversationId, { reply, startedAt: reply.startedAt });
          } else if (event.type === "error") {
            const errorContent = typeof event.message === "string" ? event.message : "The AI provider request failed. Retry this response.";
            reply.content = reply.content ? `${reply.content}\n\n${errorContent}` : errorContent;
            reply.error = true;
            failed = true;
            setConversations((current) => current.map((chat) => chat.id === conversationId ? {
              ...chat,
              messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
            } : chat));
          } else if (event.type === "done") {
            window.dispatchEvent(new Event("neoum:library-updated"));
            if (event.stopped === true) reply.stopped = true;
            // The answer is persisted before `done`; do not wait for transport EOF.
            requestTitle();
          }
          if (typeof event.elapsedMs === "number" && Number.isFinite(event.elapsedMs) && event.elapsedMs >= 0) reply.elapsedMs = event.elapsedMs;
        };

        while (true) {
          const { value, done } = await reader.read();
          controller.signal.throwIfAborted();
          buffer += decoder.decode(value, { stream: !done });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() || "";
          blocks.forEach((block) => applyEvent(readSseEvent(block)));
          if (done) break;
        }
        if (buffer.trim()) applyEvent(readSseEvent(buffer));
        if (!failed) setConversations((current) => current.map((chat) => chat.id === conversationId ? {
          ...chat,
          updatedAt: Date.now(),
          messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
        } : chat));
        requestTitle();
      } catch (cause) {
        if (controller.signal.aborted) return;
        reply.content = cause instanceof Error ? cause.message : "The AI provider request failed. Retry this response.";
        reply.error = true;
        setConversations((current) => current.map((chat) => chat.id === conversationId ? {
          ...chat,
          messages: chat.messages.map((message) => message.id === assistantId ? { ...reply } : message),
        } : chat));
      } finally {
        if (remoteControllers.current.get(conversationId) === controller) finishReply(conversationId);
      }
    })();
  }

  function showAIError(content: string) {
    const id = activeId || crypto.randomUUID();
    const message: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content, attachments: [], error: true };
    setConversations((current) => {
      const existing = current.find((chat) => chat.id === id);
      return [{ id, title: existing?.title || "Provider connection", updatedAt: Date.now(), pinned: existing?.pinned, messages: [...(existing?.messages || []), message] }, ...current.filter((chat) => chat.id !== id)];
    });
    setActiveId(id);
  }

  const sortedConversations = hydrated && !historyLoading ? [...conversations].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt) : [];

  return { conversations: sortedConversations, activeId, setActiveId, addMessage, stopResponse, retryResponse, deleteConversation, deleteAllConversations, renameConversation, togglePinConversation, editMessage, replyStage: activeId ? replyStages[activeId] : undefined, isReplying: activeId !== null && pendingIds.includes(activeId), activeChat: conversations.find((chat) => chat.id === activeId), historyLoading, workspaceReady: hydrated && !historyLoading, showAIError };
}
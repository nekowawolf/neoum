"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import Header from "@/components/Header";
import ChatWelcomeHeading from "@/components/chat/ChatWelcomeHeading";
import ChatComposer from "@/components/chat/ChatComposer";
import ChatSidebar from "@/components/chat/ChatSidebar";
import ChatSearch from "@/components/chat/ChatSearch";
import ChatMessageItem from "@/components/chat/ChatMessageItem";
import ChatSettings from "@/components/chat/ChatSettings";
import AttachmentPreviewProvider from "@/components/chat/AttachmentPreviewProvider";
import NeoumLoading from "@/components/ui/neoumloading";
import { useConversations } from "@/hooks/useConversations";
import { chatMetadataTitle } from "@/constants/metadataTemplates";
import { useTheme } from "@/hooks/useTheme";
import { isPageReload, useReloadState } from "@/hooks/useReloadState";
import { useAIProviders } from "@/hooks/useAIProviders";
import { isRealAIEnabled } from "@/lib/ai-api";
import { selectedEffort } from "@/lib/ai-options";
import { CHAT_MODELS, getThinkingOptions } from "@/constants/models";
import type { ChatMessage, ThinkingLevel } from "@/types/chat";

interface ChatWorkspaceProps {
  authEnabled?: boolean;
  defaultPassword?: boolean;
  onAutoLockDaysChange?: (days: 3 | 6 | 12) => void;
  onPasswordChanged?: () => void;
  onLogout?: () => void;
  loggingOut?: boolean;
}

export default function ChatWorkspace(props: ChatWorkspaceProps) {
  const chatState = useConversations();

  // Mount the composer in its restored layout, never in a temporary New chat layout.
  if (!chatState.workspaceReady) return (
    <main className="flex min-h-dvh items-center justify-center px-6" aria-busy="true">
      <NeoumLoading label="Loading your workspace" />
    </main>
  );

  return <ReadyChatWorkspace {...props} chatState={chatState} />;
}

function ReadyChatWorkspace({ chatState, authEnabled = false, defaultPassword = false, onAutoLockDaysChange, onPasswordChanged, onLogout, loggingOut = false }: ChatWorkspaceProps & { chatState: ReturnType<typeof useConversations> }) {
  const { conversations, activeId, setActiveId, addMessage, stopResponse, retryResponse, deleteConversation, deleteAllConversations, renameConversation, togglePinConversation, editMessage, activeChat, isReplying, replyStage, showAIError } = chatState;
  const aiProviders = useAIProviders();
  const realAI = isRealAIEnabled();
  useTheme();
  useEffect(() => {
    const title = chatMetadataTitle(activeChat?.title);
    document.title = title;
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute("content", title);
  }, [activeChat?.title]);
  const [sidebarOpen, setSidebarOpen] = useReloadState("neoum-sidebar-open", false, (value): value is boolean => typeof value === "boolean");
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [model, setModel] = useState<string>(CHAT_MODELS[0].id);
  const [thinking, setThinking] = useState<ThinkingLevel>(realAI ? "" : "medium");
  const [draftVersion, setDraftVersion] = useState(0);
  const [animateComposer, setAnimateComposer] = useState(true);
  const [historyMessageIds, setHistoryMessageIds] = useState<Set<string>>(() => new Set(activeChat?.messages.map((message) => message.id)));
  const reduceMotion = useReducedMotion();
  const hasMessages = Boolean(activeChat?.messages.length);
  const previousChatRef = useRef<string | null>(null);
  const initialScroll = useRef(true);
  const scrollSignature = useRef("");
  const activeModel = realAI && !aiProviders.models.some((item) => item.id === model)
    ? aiProviders.defaultModelId || aiProviders.models[0]?.id || ""
    : model;
  const activeEfforts = aiProviders.models.find((item) => item.id === activeModel)?.reasoningEfforts || [];
  const activeThinking: ThinkingLevel = realAI
    ? selectedEffort(activeEfforts, thinking) as ThinkingLevel
    : thinking;

  /* Conversation Navigation & Scroll Position */
  function selectModel(id: string) {
    setModel(id);
    if (realAI) {
      const efforts = aiProviders.models.find((item) => item.id === id)?.reasoningEfforts || [];
      setThinking(selectedEffort(efforts) as ThinkingLevel);
      return;
    }
    if (!getThinkingOptions(id).some((option) => option.value === thinking)) setThinking("high");
  }

  function newChat() {
    if (realAI) setModel("");
    setAnimateComposer(true);
    setHistoryMessageIds(new Set());
    setActiveId(null);
    setSearchOpen(false);
    setDraftVersion((current) => current + 1);
    if (window.matchMedia("(max-width: 600px)").matches) setSidebarOpen(false);
  }

  function selectChat(id: string) {
    setAnimateComposer(false);
    setHistoryMessageIds(new Set(conversations.find((chat) => chat.id === id)?.messages.map((message) => message.id)));
    if (id !== activeId) setDraftVersion((current) => current + 1);
    setActiveId(id);
    setSearchOpen(false);
    if (window.matchMedia("(max-width: 600px)").matches) setSidebarOpen(false);
  }

  function sendMessage(message: ChatMessage) {
    setAnimateComposer(true);
    addMessage(message);
  }

  /* Navigation Must Reset Scroll Before Paint, Not Animate From the Previous Chat. */
  useLayoutEffect(() => {
    const changedConversation = previousChatRef.current !== activeId;
    previousChatRef.current = activeId;
    if (changedConversation && !initialScroll.current) window.scrollTo({ top: activeId ? document.documentElement.scrollHeight : 0, behavior: "instant" });
  }, [activeId]);

  useLayoutEffect(() => {
    const signature = JSON.stringify([activeId, activeChat?.messages.length, replyStage?.phase]);
    if (scrollSignature.current === signature) return;
    scrollSignature.current = signature;
    let restored: number | null = null;
    if (initialScroll.current && activeId && isPageReload()) {
      try {
        const saved = JSON.parse(sessionStorage.getItem("neoum-chat-scroll") ?? "null");
        if (saved?.id === activeId && Number.isFinite(saved.y) && saved.y >= 0) restored = saved.y;
      } catch { /* Fall back to the conversation's latest message. */ }
    }
    initialScroll.current = false;
    window.scrollTo({ top: activeId ? restored ?? document.documentElement.scrollHeight : 0, behavior: "instant" });
  }, [activeId, activeChat?.messages.length, replyStage?.phase]);

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const save = () => {
      try { sessionStorage.setItem("neoum-chat-scroll", JSON.stringify({ id: activeId, y: window.scrollY })); } catch { /* Optional tab state. */ }
    };
    window.addEventListener("scroll", save, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", save);
      window.history.scrollRestoration = previous;
    };
  }, [activeId]);

  return (
    <MotionConfig reducedMotion="user">
      <AttachmentPreviewProvider>{(filePreviewOpen) => {
        // Only document previews suppress the sidebar; image lightboxes leave the layout unchanged.
        const sidebarVisible = sidebarOpen && !filePreviewOpen;
        return <div className={`min-h-dvh overflow-x-clip [--sidebar-width:290px] [--sidebar-offset:314px] mobile:[--sidebar-width:min(278px,calc(100vw-56px))] mobile:[--sidebar-offset:calc(var(--sidebar-width)+24px)] ${sidebarVisible ? "sidebar-open" : ""}`}>
        {/* Desktop Push Layout & Stationary Mobile Workspace */}
        <ChatSidebar open={sidebarVisible} onClose={() => setSidebarOpen(false)} conversations={conversations} activeId={activeId} onSelect={selectChat} onDelete={deleteConversation} onRename={renameConversation} onTogglePin={togglePinConversation} onNewChat={newChat} onSearch={() => setSearchOpen(true)} onSettings={() => setSettingsOpen(true)} />
        <div className="workspace-surface flex min-h-dvh min-w-0 flex-col ml-0 transition-[margin-left,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]">
        <Header sidebarOpen={sidebarVisible} onOpenSidebar={() => { if (!filePreviewOpen) setSidebarOpen((current) => !current); }} onOpenSearch={() => setSearchOpen(true)} onNewChat={newChat} model={activeModel} thinking={activeThinking} onModelChange={selectModel} onThinkingChange={setThinking} realAI={realAI} models={aiProviders.models} defaultModelId={aiProviders.defaultModelId} modelsLoading={aiProviders.loading} providerCount={aiProviders.providers.length} onSetDefaultModel={aiProviders.setDefault} onRefreshModels={aiProviders.refreshProviders} onAIError={showAIError} />

        {/* Welcome Screen & Conversation Content */}
        <main id="main-content" tabIndex={-1} className={`relative [overflow-anchor:none] pb-6 mx-auto flex w-full max-w-[720px] flex-1 flex-col px-4 sm:px-6 ${hasMessages ? "pt-8" : "pt-[clamp(100px,21.5dvh,220px)] [@media(max-height:600px)]:pt-10"}`}>
          {!hasMessages && <ChatWelcomeHeading key={draftVersion} />}
          {hasMessages && (
            <div key={activeId} className="conversation-content flex min-h-0 flex-1 flex-col">
              <h1 className="sr-only">{activeChat?.title}</h1>
              <div className="flex-1 space-y-7 pb-10" role="log" aria-label="Conversation messages" aria-busy={isReplying}>
                {[...(activeChat?.messages ?? []), ...(replyStage?.phase === "thinking" && !activeChat?.messages.some((message) => message.id === replyStage.messageId) ? [{ id: replyStage.messageId, role: "assistant" as const, content: "", attachments: [] }] : [])].map((message) => (
                  <ChatMessageItem key={message.id} message={message} replyPhase={replyStage?.messageId === message.id ? replyStage.phase : undefined} animateEntrance={!historyMessageIds.has(message.id)} isReplying={isReplying} onRetry={() => retryResponse(message.id)} otherAttachmentCount={(activeChat?.messages.reduce((total, item) => total + item.attachments.length, 0) ?? 0) - message.attachments.length} onEdit={(content, attachments) => { if (activeId) editMessage(activeId, message.id, content, attachments, activeModel, activeThinking); }} />
                ))}
              </div>

            </div>
          )}

          {/* Animate Home/Docking Only, Never Navigation Between Saved Chats. */}
          <motion.div layout="position" layoutDependency={hasMessages} transformTemplate={reduceMotion || !animateComposer ? () => "none" : undefined} transition={{ layout: { duration: reduceMotion || !animateComposer ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] } }} className={`z-20 w-full ${hasMessages ? "sticky bottom-0 bg-background pt-3 pb-[max(12px,env(safe-area-inset-bottom))]" : "relative"}`}>
            <ChatComposer key={draftVersion} isDocked={hasMessages} onSend={sendMessage} model={activeModel} thinking={activeThinking} onModelChange={selectModel} onThinkingChange={setThinking} isReplying={isReplying} onStop={stopResponse} existingAttachmentCount={activeChat?.messages.reduce((total, message) => total + message.attachments.length, 0) ?? 0} realAI={realAI} models={aiProviders.models} defaultModelId={aiProviders.defaultModelId} modelsLoading={aiProviders.loading} providerCount={aiProviders.providers.length} onSetDefaultModel={aiProviders.setDefault} onRefreshModels={aiProviders.refreshProviders} onAIError={showAIError} />
          </motion.div>
        </main>
        </div>

        {/* Workspace History & Search Dialogs */}
        {searchOpen && <ChatSearch open onClose={() => setSearchOpen(false)} conversations={conversations} onSelect={selectChat} />}
        {settingsOpen && <ChatSettings onClose={() => setSettingsOpen(false)} hasChats={conversations.length > 0} conversations={conversations} onDeleteAll={() => { deleteAllConversations(); setDraftVersion((current) => current + 1); }} providers={aiProviders.providers} providersLoading={aiProviders.providersLoading} providersError={aiProviders.error} onAddProvider={async (provider) => { await aiProviders.addProvider(provider); }} onDeleteProvider={aiProviders.deleteProvider} onToggleProvider={aiProviders.updateProvider} onDefaultProvider={aiProviders.setDefaultProvider} authEnabled={authEnabled} defaultPassword={defaultPassword} onAutoLockDaysChange={onAutoLockDaysChange} onPasswordChanged={onPasswordChanged} onLogout={onLogout} loggingOut={loggingOut} />}
      </div>;
      }}
      </AttachmentPreviewProvider>
    </MotionConfig>
  );
}
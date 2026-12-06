"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "framer-motion";
import Header from "@/components/Header";
import Logo from "@/components/Logo";
import ChatComposer from "@/components/chat/ChatComposer";
import ChatSidebar from "@/components/chat/ChatSidebar";
import ChatSearch from "@/components/chat/ChatSearch";
import ChatMessageItem from "@/components/chat/ChatMessageItem";
import ChatSettings from "@/components/chat/ChatSettings";
import { useConversations } from "@/hooks/useConversations";
import { useTheme } from "@/hooks/useTheme";
import { CHAT_MODELS, getThinkingOptions } from "@/constants/models";
import type { ThinkingLevel } from "@/types/chat";

export default function ChatWorkspace() {
  const { conversations, activeId, setActiveId, addMessage, deleteConversation, deleteAllConversations, renameConversation, togglePinConversation, editMessage, activeChat, isReplying } = useConversations();
  useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [model, setModel] = useState<string>(CHAT_MODELS[0].id);
  const [thinking, setThinking] = useState<ThinkingLevel>("medium");
  const [draftVersion, setDraftVersion] = useState(0);
  const hasMessages = Boolean(activeChat?.messages.length);
  const reduceMotion = useReducedMotion();
  const previousChatRef = useRef<string | null>(null);
  const layoutTransition = { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const };

  /* Conversation Navigation & Scroll Position */
  function selectModel(id: string) {
    setModel(id);
    if (!getThinkingOptions(id).some((option) => option.value === thinking)) setThinking("high");
  }

  function newChat() {
    setActiveId(null);
    setSearchOpen(false);
    setDraftVersion((current) => current + 1);
    if (window.matchMedia("(max-width: 600px)").matches) setSidebarOpen(false);
  }

  function selectChat(id: string) {
    setActiveId(id);
    setSearchOpen(false);
    if (window.matchMedia("(max-width: 600px)").matches) setSidebarOpen(false);
  }

  useEffect(() => {
    const changedConversation = previousChatRef.current !== activeId;
    previousChatRef.current = activeId;
    if (!activeId) return;
    // Include the sticky composer and recheck after message/layout animations settle.
    function scrollToBottom() {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduceMotion || changedConversation ? "instant" : "smooth" });
    }
    const timer = window.setTimeout(scrollToBottom, 40);
    const settledTimer = window.setTimeout(scrollToBottom, 400);
    return () => { window.clearTimeout(timer); window.clearTimeout(settledTimer); };
  }, [activeId, activeChat?.messages.length, isReplying, reduceMotion]);

  return (
    <MotionConfig reducedMotion="user">
      <div className={`workspace-shell ${sidebarOpen ? "sidebar-open" : ""}`}>
        {/* Desktop Push Layout & Stationary Mobile Workspace */}
        <ChatSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} conversations={conversations} activeId={activeId} onSelect={selectChat} onDelete={deleteConversation} onRename={renameConversation} onTogglePin={togglePinConversation} onNewChat={newChat} onSearch={() => setSearchOpen(true)} onSettings={() => setSettingsOpen(true)} />
        <div className="workspace-surface">
        <Header sidebarOpen={sidebarOpen} onOpenSidebar={() => setSidebarOpen((current) => !current)} onOpenSearch={() => setSearchOpen(true)} onNewChat={newChat} model={model} thinking={thinking} onModelChange={selectModel} onThinkingChange={setThinking} />

        {/* Welcome Screen & Conversation Content */}
        <main id="main-content" tabIndex={-1} className={`workspace-main mx-auto flex w-full max-w-[720px] flex-1 flex-col px-4 sm:px-6 ${hasMessages ? "has-conversation" : "welcome-layout"}`}>
          {!hasMessages && (
            <div className="welcome-heading w-full">
              <div className="mb-6 flex flex-col items-center justify-center gap-2.5 text-center sm:mb-7 sm:flex-row sm:gap-3">
                <Logo className="size-10 sm:size-9" />
                <h1 className="text-[19px] leading-snug font-semibold tracking-tight sm:text-[24px]">Where would you like to begin?</h1>
              </div>
            </div>
          )}
          {hasMessages && (
            <div key={activeId} className="conversation-content flex min-h-0 flex-1 flex-col">
              <h1 className="sr-only">{activeChat?.title}</h1>
              <div className="flex-1 space-y-7 pb-10" role="log" aria-label="Conversation messages" aria-busy={isReplying}>
                {activeChat?.messages.map((message) => (
                  <ChatMessageItem key={message.id} message={message} onEdit={(content, attachments) => { if (activeId) editMessage(activeId, message.id, content, attachments); }} />
                ))}
                {/* Two-Second Demo Loading Before the Assistant Reply */}
                <AnimatePresence mode="popLayout">
                  {isReplying && <motion.div key="demo-loading" role="status" aria-label="Neoum is thinking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: reduceMotion ? 0 : 0.2 }} className="thinking-status flex items-center gap-3 py-2"><div className="thinking-logo w-fit" aria-hidden="true"><Logo className="size-8" /></div><span className="thinking-label text-sm">Thinking</span></motion.div>}
                </AnimatePresence>
              </div>

            </div>
          )}

          {/* Shared Composer Layout Animation: Welcome to Bottom Dock */}
          <motion.div layout="position" transition={{ layout: reduceMotion ? { duration: 0 } : layoutTransition }} className={`composer-dock ${hasMessages ? "is-docked" : ""}`}>
            <ChatComposer key={draftVersion} isDocked={hasMessages} onSend={addMessage} model={model} thinking={thinking} onModelChange={selectModel} onThinkingChange={setThinking} isReplying={isReplying} />
          </motion.div>
        </main>
        </div>

        {/* Workspace History & Search Dialogs */}
        {searchOpen && <ChatSearch open onClose={() => setSearchOpen(false)} conversations={conversations} onSelect={selectChat} />}
        {settingsOpen && <ChatSettings onClose={() => setSettingsOpen(false)} hasChats={conversations.length > 0} onDeleteAll={() => { deleteAllConversations(); setDraftVersion((current) => current + 1); }} />}
      </div>
    </MotionConfig>
  );
}
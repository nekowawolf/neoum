"use client";

import { FiSearch, FiSidebar } from "react-icons/fi";
import { TbMessageCirclePlus } from "react-icons/tb";
import Logo from "@/components/Logo";
import ChatModelPicker from "@/components/chat/ChatModelPicker";
import type { ThinkingLevel } from "@/types/chat";
import type { AIModel } from "@/lib/ai-api";

interface HeaderProps {
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
  onNewChat: () => void;
  sidebarOpen: boolean;
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
  realAI?: boolean;
  models?: AIModel[];
  defaultModelId?: string | null;
  modelsLoading?: boolean;
  providerCount?: number;
  onSetDefaultModel?: (id: string) => Promise<void>;
  onRefreshModels?: () => Promise<unknown>;
  onAIError?: (message: string) => void;
}

export default function Header({ onOpenSidebar, onOpenSearch, onNewChat, sidebarOpen, model, thinking, onModelChange, onThinkingChange, realAI, models, defaultModelId, modelsLoading, providerCount, onSetDefaultModel, onRefreshModels, onAIError }: HeaderProps) {
  return (
    <header className="workspace-header relative z-30 flex h-20 shrink-0 items-center justify-between gap-4 px-4 sm:px-6">
      {/* Mobile Sidebar Toggle & Shared Model Preferences */}
      <div className="mobile-header-controls hidden mobile:fixed mobile:top-5 mobile:left-4 mobile:flex mobile:max-w-[calc(100vw-32px)] mobile:min-w-0 mobile:items-center mobile:gap-1.5 mobile:rounded-[999px] mobile:bg-background">
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" aria-label={sidebarOpen ? "Close chat history" : "Open chat history"} aria-expanded={sidebarOpen} aria-controls="chat-history" onClick={onOpenSidebar}><FiSidebar /></button>
        <ChatModelPicker model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} placement="bottom" align="left" realAI={realAI} models={models} defaultModelId={defaultModelId} modelsLoading={modelsLoading} providerCount={providerCount} onSetDefault={onSetDefaultModel} onRefreshModels={onRefreshModels} onError={onAIError} />
      </div>
      {/* Brand & Workspace Navigation */}
      <div className="desktop-header-controls fixed top-[15px] left-6 flex rounded-[999px] bg-background aria-hidden:invisible aria-hidden:pointer-events-none mobile:hidden items-center gap-3 sm:gap-3.5" aria-hidden={sidebarOpen} inert={sidebarOpen}>
        <button type="button" onClick={onNewChat} aria-label="Neoum home" className="brand-home-button rounded-lg"><Logo className="size-7" /></button>
        <nav aria-label="Workspace navigation" className="border border-solid border-divider bg-card flex items-center gap-0.5 rounded-full p-1">
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" aria-label={sidebarOpen ? "Close chat history" : "Open chat history"} aria-expanded={sidebarOpen} aria-controls="chat-history" title="Chat history" onClick={onOpenSidebar}><FiSidebar /></button>
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" aria-label="Search chats" aria-haspopup="dialog" title="Search chats" onClick={onOpenSearch}><FiSearch /></button>
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" aria-label="New chat" title="New chat" onClick={onNewChat}><TbMessageCirclePlus /></button>
        </nav>
      </div>
    </header>
  );
}
"use client";

import { FiSearch, FiSidebar } from "react-icons/fi";
import { TbMessageCirclePlus } from "react-icons/tb";
import Logo from "@/components/Logo";
import ChatModelPicker from "@/components/chat/ChatModelPicker";
import type { ThinkingLevel } from "@/types/chat";

interface HeaderProps {
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
  onNewChat: () => void;
  sidebarOpen: boolean;
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
}

export default function Header({ onOpenSidebar, onOpenSearch, onNewChat, sidebarOpen, model, thinking, onModelChange, onThinkingChange }: HeaderProps) {
  return (
    <header className="workspace-header flex h-20 shrink-0 items-center justify-between gap-4 px-4 sm:px-6">
      {/* Mobile Sidebar Toggle & Shared Model Preferences */}
      <div className="mobile-header-controls">
        <button type="button" className="icon-button" aria-label={sidebarOpen ? "Close chat history" : "Open chat history"} aria-expanded={sidebarOpen} aria-controls="chat-history" onClick={onOpenSidebar}><FiSidebar /></button>
        <ChatModelPicker model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} placement="bottom" align="left" />
      </div>
      {/* Brand & Workspace Navigation */}
      <div className="desktop-header-controls items-center gap-3 sm:gap-3.5" aria-hidden={sidebarOpen} inert={sidebarOpen}>
        <button type="button" onClick={onNewChat} aria-label="Neoum home" className="brand-home-button rounded-lg"><Logo className="size-7" /></button>
        <nav aria-label="Workspace navigation" className="workspace-navigation card-color flex items-center gap-0.5 rounded-full p-1">
          <button type="button" className="icon-button" aria-label={sidebarOpen ? "Close chat history" : "Open chat history"} aria-expanded={sidebarOpen} aria-controls="chat-history" title="Chat history" onClick={onOpenSidebar}><FiSidebar /></button>
          <button type="button" className="icon-button" aria-label="Search chats" aria-haspopup="dialog" title="Search chats" onClick={onOpenSearch}><FiSearch /></button>
          <button type="button" className="icon-button" aria-label="New chat" title="New chat" onClick={onNewChat}><TbMessageCirclePlus /></button>
        </nav>
      </div>
    </header>
  );
}
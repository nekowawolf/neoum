"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiMoreHorizontal, FiSearch, FiSettings, FiSidebar, FiTrash2, FiX } from "react-icons/fi";
import { TbCircleDashed, TbMessageCirclePlus, TbPin, TbPinnedOff } from "react-icons/tb";
import { VscEdit } from "react-icons/vsc";
import Logo from "@/components/Logo";
import Dialog from "@/components/ui/dialog";
import Dropdown from "@/components/ui/dropdown";
import type { Conversation } from "@/types/chat";

interface ChatSidebarProps {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onNewChat: () => void;
  onSearch: () => void;
  onSettings: () => void;
}

export default function ChatSidebar({ open, onClose, conversations, activeId, onSelect, onDelete, onRename, onTogglePin, onNewChat, onSearch, onSettings }: ChatSidebarProps) {
  const reduceMotion = useReducedMotion();
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
  const [title, setTitle] = useState("");
  const titleError = title.length > 50 ? "Chat name can't exceed 50 characters" : "";
  const sections = [
    { title: "Pinned", chats: conversations.filter((chat) => chat.pinned) },
    { title: "Chats", chats: conversations.filter((chat) => !chat.pinned) },
  ];

  /* Non-Modal Sidebar: Keep the Workspace Interactive */
  useEffect(() => {
    if (!open) return;
    function dismiss(event: KeyboardEvent) {
      if (document.querySelector('#attachment-preview[aria-modal="true"]:not([aria-hidden="true"])')) return;
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) {
        onClose();
        Array.from(document.querySelectorAll<HTMLButtonElement>('.workspace-header button[aria-controls="chat-history"]')).find((button) => button.offsetParent !== null)?.focus();
      }
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [open, onClose]);

  return (
    <>
    <motion.aside id="chat-history" aria-label="Chat history" aria-hidden={!open} inert={!open} initial={false} animate={{ x: open ? "0%" : "-115%", opacity: open ? 1 : 0 }} transition={reduceMotion ? { duration: 0 } : { duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className="fixed z-40 top-3 bottom-3 left-3 flex w-[var(--sidebar-width)] flex-col m-0 border border-solid border-divider rounded-3xl bg-[var(--sidebar-bg)] shadow-dropdown text-primary">
      <div className="sidebar-header flex min-h-[70px] items-center justify-between gap-2 px-5 py-3.5">
        {/* Sidebar Brand & Compact Navigation */}
        <button type="button" className="sidebar-brand flex items-center gap-[3px] rounded-[10px] text-[19px] font-semibold tracking-[-0.04em] focus-visible:outline-none focus-visible:bg-sidebar-active" onClick={onNewChat} aria-label="Neoum home"><Logo className="size-6" /><span>Neoum</span></button>
        <div className="flex items-center gap-1">
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" onClick={onSearch} aria-label="Search chats" title="Search chats"><FiSearch /></button>
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" onClick={onClose} aria-label="Close chat history" title="Close sidebar"><FiSidebar /></button>
        </div>
      </div>
      {/* Full-Width New Conversation Action */}
      <div className="px-5 pt-2 pb-4"><button type="button" className="sidebar-new-chat flex w-full min-h-12 items-center justify-center gap-[9px] border border-solid border-divider rounded-full bg-card text-primary text-[15px] shadow-[var(--new-chat-shadow)] hover:bg-sidebar-hover" onClick={onNewChat}><TbMessageCirclePlus aria-hidden="true" />New chat</button></div>

      {/* Local Conversation History */}
      <div className="flex flex-col mx-2.5 mb-2.5 px-4 overscroll-contain [scrollbar-gutter:stable] min-h-0 flex-1 overflow-y-auto pb-4">
        {conversations.length === 0 ? (
          <div className="flex min-h-[180px] flex-1 flex-col items-center justify-center gap-3 pb-12 text-[14px] text-muted"><TbCircleDashed className="size-7" aria-hidden="true" /><p>No chat history</p></div>
        ) : (
          sections.filter((section) => section.chats.length > 0).map((section) => <section key={section.title} aria-label={section.title}>
            <h3 className="px-1 text-muted py-3 text-xs font-medium">{section.title}</h3><ul className="space-y-1">
            {section.chats.map((chat) => (
              <li key={chat.id} className="conversation-item relative">
                <div className={`conversation-row group flex min-w-0 flex-1 items-center gap-1 rounded-xl ${activeId === chat.id ? "is-active" : ""}`}>
                <button type="button" aria-current={activeId === chat.id ? "true" : undefined} onClick={() => onSelect(chat.id)} className="flex min-w-0 flex-1 items-center rounded-xl py-3 pr-1 pl-3 text-left text-base"><span className="truncate">{chat.title}</span></button>
                <button type="button" className="flex w-7 h-8 shrink-0 items-center justify-center rounded-lg text-icon hover:bg-hover aria-pressed:text-accent" aria-label={`${chat.pinned ? "Unpin" : "Pin"} ${chat.title}`} aria-pressed={Boolean(chat.pinned)} title={chat.pinned ? "Unpin chat" : "Pin chat"} onClick={() => onTogglePin(chat.id)}><TbPin className="size-4" aria-hidden="true" /></button>
                <Dropdown label={`Actions for ${chat.title}`} trigger={() => <FiMoreHorizontal />} align="right" portal className="conversation-menu mr-1" panelClassName="w-[180px] rounded-2xl!">
                  {(close) => <>
                    <button type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px]" onClick={() => { close(); setTitle(chat.title); setRenameTarget(chat); }}><VscEdit />Rename</button>
                    <button type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px]" onClick={() => { close(); onTogglePin(chat.id); }}>{chat.pinned ? <TbPinnedOff /> : <TbPin />}{chat.pinned ? "Unpin" : "Pin"}</button>
                    <div className="border-t border-solid border-divider my-1" />
                    <button type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px] danger-text" onClick={() => { close(); setDeleteTarget(chat); }}><FiTrash2 />Delete</button>
                  </>}
                </Dropdown>
                </div>
              </li>
            ))}
          </ul></section>)
        )}
      </div>
      <div className="flex shrink-0 justify-start mx-5 border-t border-solid border-divider py-3"><button type="button" className="sidebar-settings-button flex items-center gap-2 rounded-xl px-3 py-2.5 text-secondary text-[13px] hover:bg-sidebar-hover" aria-haspopup="dialog" onClick={onSettings}><FiSettings aria-hidden="true" />Settings</button></div>
    </motion.aside>
    {/* Explicit Confirmation Before Permanent Local Deletion */}
    {deleteTarget && <Dialog open onClose={() => setDeleteTarget(null)} title="Delete chat" id="delete-chat" role="alertdialog" describedBy="delete-chat-description" className="inset-4 w-[420px] m-auto" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete chat</div>}>
      <div className="p-6 pt-3">
        <p id="delete-chat-description" className="text-secondary text-sm leading-6">This chat will be deleted and can&apos;t be recovered</p>
        <div className="mt-7 flex justify-end gap-3">
          <button type="button" autoFocus className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 danger-action" onClick={() => { onDelete(deleteTarget.id); setDeleteTarget(null); }}>Delete</button>
        </div>
      </div>
    </Dialog>}
    {/* Chat Name Editor */}
    {renameTarget && <Dialog open onClose={() => setRenameTarget(null)} title="Edit name" id="rename-chat" className="inset-4 w-[420px] m-auto w-[700px]" header={<div className="flex items-center justify-between gap-4 px-5 pt-5 pb-3.5"><span className="text-lg font-medium" aria-hidden="true">Edit name</span><button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-8" aria-label="Close edit name" onClick={() => setRenameTarget(null)}><FiX /></button></div>}>
      <form className="rename-chat-form px-5 pb-5" onSubmit={(event) => { event.preventDefault(); if (!title.trim() || titleError) return; onRename(renameTarget.id, title); setRenameTarget(null); }}>
        <label htmlFor="chat-title" className="sr-only">Chat name</label>
        <input autoFocus id="chat-title" value={title} onChange={(event) => setTitle(event.target.value)} aria-invalid={Boolean(titleError)} aria-describedby={titleError ? "chat-title-error" : undefined} autoComplete="off" className="w-full min-w-0 min-h-[54px] border border-solid border-transparent rounded-xl bg-hover px-3.5 py-3 text-primary aria-invalid:border-[#f87171]" />
        {titleError && <p id="chat-title-error" role="alert" className="danger-text mt-2 text-sm">{titleError}</p>}
        <div className="mt-4 flex justify-end gap-2"><button type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 bg-hover" onClick={() => setRenameTarget(null)}>Cancel</button><button type="submit" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 primary-action" disabled={!title.trim() || Boolean(titleError)}>Confirm</button></div>
      </form>
    </Dialog>}
    </>
  );
}
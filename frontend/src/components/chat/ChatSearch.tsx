"use client";

import { useEffect, useMemo, useState } from "react";
import { FiSearch, FiX } from "react-icons/fi";
import Dialog from "@/components/ui/dialog";
import NeoumLoading from "@/components/ui/neoumloading";
import type { Conversation } from "@/types/chat";

interface ChatSearchProps {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  onSelect: (id: string) => void;
}

export default function ChatSearch({ open, onClose, conversations, onSelect }: ChatSearchProps) {
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const expanded = normalizedQuery.length > 0;
  const searching = expanded && normalizedQuery !== settledQuery;

  /* Debounced Local Search: Discard Pending Work When the Query Changes or Closes */
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(normalizedQuery), 450);
    return () => window.clearTimeout(timer);
  }, [normalizedQuery]);

  const results = useMemo(() => {
    if (!settledQuery) return [];
    return conversations.filter((chat) => `${chat.title} ${chat.messages.map((message) => message.content).join(" ")}`.toLowerCase().includes(settledQuery));
  }, [conversations, settledQuery]);

  return (
    <Dialog open={open} onClose={onClose} title="Search chats" id="chat-search" className="search-dialog" header={
      <div className="flex min-h-[68px] items-center gap-3 px-[18px] py-3.5">
        <label htmlFor="conversation-search" className="sr-only">Search your conversations</label>
        <FiSearch className="text-secondary text-[20px] shrink-0" aria-hidden="true" />
        <input autoFocus id="conversation-search" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }} placeholder="Search chat content..." aria-controls={expanded ? "conversation-search-results" : undefined} className="w-full border-0 border-none outline-none focus-visible:![outline-style:none] focus-visible:![outline-width:3px] focus-visible:![outline-color:currentColor] py-1.5 text-[15px] placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none min-w-0 flex-1 bg-transparent" />
        <span className="w-px h-6 bg-divider" aria-hidden="true" />
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-8 !text-lg" aria-label="Close search chats" onClick={onClose}><FiX /></button>
      </div>
    }>
      {/* The Input Stays Anchored While Its Results Card Expands Downward */}
      <div className={`search-results-expansion ${expanded ? "is-expanded" : ""}`} inert={!expanded} aria-hidden={!expanded}>
        <div className="min-h-0 overflow-hidden">
          <div id="conversation-search-results" className="search-results" aria-live="polite" aria-busy={searching}>
            {expanded && (searching ? <div className="flex min-h-[152px] flex-col items-center justify-center gap-3.5 text-[14px]"><NeoumLoading size={40} label="Searching conversations" /></div> : results.length === 0 ? <div className="flex min-h-[152px] flex-col items-center justify-center gap-3.5 text-[14px] text-muted"><FiSearch className="size-7" aria-hidden="true" /><p>No relevant results</p></div> : (
              <ul className="space-y-1">{results.map((chat) => {
                const match = chat.messages.find((message) => message.content.toLowerCase().includes(settledQuery));
                return <li key={chat.id}><button type="button" className="min-w-0 flex w-full items-center gap-3 rounded-xl p-3 text-left text-[14px] hover:bg-hover" onClick={() => onSelect(chat.id)}><span className="block truncate text-sm">{chat.title}</span>{match && <span className="text-secondary mt-1 block truncate text-xs">{match.content}</span>}</button></li>;
              })}</ul>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
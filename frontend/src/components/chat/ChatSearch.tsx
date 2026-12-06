"use client";

import { useEffect, useMemo, useState } from "react";
import { FiSearch, FiX } from "react-icons/fi";
import Logo from "@/components/Logo";
import Dialog from "@/components/ui/dialog";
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
      <div className="search-input-row">
        <label htmlFor="conversation-search" className="sr-only">Search your conversations</label>
        <FiSearch className="search-input-icon shrink-0" aria-hidden="true" />
        <input autoFocus id="conversation-search" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }} placeholder="Search chat content..." aria-controls={expanded ? "conversation-search-results" : undefined} className="search-input min-w-0 flex-1 bg-transparent" />
        <span className="search-input-divider" aria-hidden="true" />
        <button type="button" className="icon-button !size-8 !text-lg" aria-label="Close search chats" onClick={onClose}><FiX /></button>
      </div>
    }>
      {/* The Input Stays Anchored While Its Results Card Expands Downward */}
      <div className={`search-results-expansion ${expanded ? "is-expanded" : ""}`} inert={!expanded} aria-hidden={!expanded}>
        <div className="search-results-clip">
          <div id="conversation-search-results" className="search-results" aria-live="polite" aria-busy={searching}>
            {expanded && (searching ? <div role="status" aria-label="Searching conversations" className="search-state"><div className="thinking-logo" aria-hidden="true"><Logo className="size-8" /></div></div> : results.length === 0 ? <div className="search-state text-muted"><FiSearch className="size-7" aria-hidden="true" /><p>No relevant results</p></div> : (
              <ul className="space-y-1">{results.map((chat) => {
                const match = chat.messages.find((message) => message.content.toLowerCase().includes(settledQuery));
                return <li key={chat.id}><button type="button" className="search-result sidebar-action" onClick={() => onSelect(chat.id)}><span className="block truncate text-sm">{chat.title}</span>{match && <span className="text-secondary mt-1 block truncate text-xs">{match.content}</span>}</button></li>;
              })}</ul>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
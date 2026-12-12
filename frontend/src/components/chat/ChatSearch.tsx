"use client";

import { useEffect, useMemo, useState } from "react";
import { FiSearch, FiX } from "react-icons/fi";
import Dialog from "@/components/ui/dialog";
import NeoumLoading from "@/components/ui/neoumloading";
import { formatSearchDate } from "@/lib/chat-time";
import type { Conversation } from "@/types/chat";

interface ChatSearchProps {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  onSelect: (id: string) => void;
}

/* Keep Matching Content in View Without Rendering Full Messages in Search Results */
function getSearchPreview(content: string, query: string) {
  const matchIndex = content.toLowerCase().indexOf(query);
  const start = Math.max(0, matchIndex - 48);
  const end = Math.min(content.length, start + Math.max(180, query.length + 96));
  const preview = content.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${preview}${end < content.length ? "…" : ""}`;
}

/* Match Literal Search Text While Preserving Its Original Casing and Safe React Rendering */
function SearchHighlight({ text, query }: { text: string; query: string }) {
  const normalizedQuery = query.replace(/\s+/g, " ").trim();
  if (!normalizedQuery) return text;
  const escapedQuery = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.split(new RegExp(`(${escapedQuery})`, "gi")).map((part, index) => index % 2 === 1
    ? <strong key={index} className="font-bold text-primary">{part}</strong>
    : part);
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
        <input autoFocus id="conversation-search" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }} placeholder="Search chats and messages..." aria-controls={expanded ? "conversation-search-results" : undefined} className="w-full border-0 border-none outline-none focus-visible:![outline-style:none] focus-visible:![outline-width:3px] focus-visible:![outline-color:currentColor] py-1.5 text-[15px] placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none min-w-0 flex-1 bg-transparent" />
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
                const previewMessage = match ?? chat.messages.find((message) => message.content.trim());
                const firstMessageDate = Date.parse(chat.messages[0]?.createdAt ?? "");
                const timestamp = Number.isFinite(firstMessageDate) ? firstMessageDate : chat.updatedAt;
                const dateLabel = formatSearchDate(timestamp);
                return (
                  <li key={chat.id}>
                    <button type="button" className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl p-3 text-left hover:bg-hover focus-visible:bg-hover" onClick={() => onSelect(chat.id)}>
                      {dateLabel && <time dateTime={new Date(timestamp).toISOString()} className="text-[11px] leading-4 text-muted">{dateLabel}</time>}
                      <span className="block w-full truncate text-sm font-medium text-primary"><SearchHighlight text={chat.title} query={settledQuery} /></span>
                      <span className="line-clamp-2 w-full text-[13px] leading-5 break-words text-secondary">{previewMessage ? <SearchHighlight text={getSearchPreview(previewMessage.content, settledQuery)} query={settledQuery} /> : "No messages yet"}</span>
                    </button>
                  </li>
                );
              })}</ul>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
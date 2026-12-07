"use client";

import { useEffect, useId, useState } from "react";
import { FiChevronDown, FiChevronRight } from "react-icons/fi";
import ChatMarkdown from "@/components/chat/ChatMarkdown";
import Logo from "@/components/Logo";
import NeoumLoading from "@/components/ui/neoumloading";
import { formatWorkedDuration } from "@/lib/chat-time";

interface ChatReasoningProps {
  reasoning?: string;
  elapsedMs?: number | null;
  startedAt?: number;
  pending: boolean;
  thinking: boolean;
  demo: boolean;
  error?: boolean;
}

export default function ChatReasoning({ reasoning, elapsedMs, startedAt, pending, thinking, demo, error }: ChatReasoningProps) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0);
  const panelId = useId();

  useEffect(() => {
    if (!pending || !startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pending, startedAt]);

  const duration = pending && startedAt ? Math.max(0, now - startedAt) : elapsedMs;
  const hasDetails = pending || Boolean(reasoning) || elapsedMs != null;
  return (
    <div className="mb-3 min-w-0">
      <div className="flex min-h-6 items-center gap-2.5">
        {pending ? <NeoumLoading size={24} label={thinking ? "Neoum is thinking" : "Neoum is responding"} /> : <Logo className="size-6" />}
        {hasDetails ? <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)} className="flex min-h-6 items-center gap-1.5 rounded-md text-left text-sm font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send">
          <span className={thinking ? "thinking-label" : ""}>{thinking ? "Thinking" : "Neoum"}</span>
          {open ? <FiChevronDown aria-hidden="true" className="shrink-0" /> : <FiChevronRight aria-hidden="true" className="shrink-0" />}
        </button> : <span className="text-sm font-medium">Neoum</span>}
        {demo && <span className="shrink-0 rounded-md border border-solid border-divider px-[5px] py-[3px] text-[9px] leading-[1.3] whitespace-nowrap text-muted">Demo</span>}
        {error && <span className="shrink-0 rounded-md border border-solid border-divider px-[5px] py-[3px] text-[9px] leading-[1.3] whitespace-nowrap text-muted">Error</span>}
      </div>
      {hasDetails && <div id={panelId} hidden={!open} role="region" aria-label="AI reasoning" className="mt-2 rounded-xl border border-solid border-divider p-3 text-secondary">
        {duration != null && <p className="mb-2 text-sm font-medium leading-6">{pending ? "Working" : "Worked"} for {formatWorkedDuration(duration)}</p>}
        <div tabIndex={open ? 0 : -1} aria-label="Reasoning text" role="region" className="max-h-72 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable] sm:max-h-80">
          {reasoning ? <ChatMarkdown content={reasoning} compact /> : <p className="text-xs leading-5 text-muted">{pending ? "Waiting for reasoning from the provider…" : "This provider did not share reasoning for this response."}</p>}
        </div>
      </div>}
    </div>
  );
}
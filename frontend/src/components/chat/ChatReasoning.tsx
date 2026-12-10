"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { FiChevronDown, FiChevronRight } from "react-icons/fi";
import ChatMarkdown from "@/components/chat/ChatMarkdown";
import Logo from "@/components/Logo";
import NeoumLoading from "@/components/ui/neoumloading";
import { getReasoningSteps, type ReasoningStep } from "@/lib/chat-reasoning";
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

function ReasoningStepItem({ step, active }: { step: ReasoningStep; active: boolean }) {
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const [showFull, setShowFull] = useState(false);
  const detailsId = useId();
  const open = expanded ?? active;

  return (
    <li className="min-w-0 border-b border-solid border-divider last:border-b-0">
      <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={() => setExpanded(!open)} className="flex min-h-10 w-full min-w-0 items-center gap-1.5 px-3.5 py-2 text-left text-sm text-secondary transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-send motion-reduce:transition-none">
        <span className="truncate">{step.title}</span>
        <FiChevronDown aria-hidden="true" className={`size-3.5 shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} />
      </button>
      <div id={detailsId} hidden={!open} className="px-3.5 pb-3 text-sm leading-6 text-muted">
        {showFull ? <div tabIndex={open ? 0 : -1} role="region" aria-label={`${step.title} details`} className="max-h-48 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable]"><ChatMarkdown content={step.content} compact /></div> : <p className="[overflow-wrap:anywhere]">{step.preview}</p>}
        {(showFull || step.content !== step.preview) && <button type="button" aria-expanded={showFull} onClick={() => setShowFull((value) => !value)} className="mt-1 rounded text-xs text-secondary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send">{showFull ? "Show less" : "Show more"}</button>}
      </div>
    </li>
  );
}

export default function ChatReasoning({ reasoning = "", elapsedMs, startedAt, pending, thinking, demo }: ChatReasoningProps) {
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(0);
  const panelId = useId();
  const steps = useMemo(() => getReasoningSteps(reasoning), [reasoning]);
  const open = expanded;

  useEffect(() => {
    if (!pending || !startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pending, startedAt]);

  const duration = pending && startedAt ? Math.max(0, now - startedAt) : elapsedMs;
  const hasDetails = pending || steps.length > 0 || elapsedMs != null;
  const latestStep = steps[steps.length - 1];
  const activity = pending ? latestStep?.title || "Thinking" : null;

  return (
    <div className="mb-3 min-w-0">
      <div className="flex min-h-6 items-center gap-2.5">
        {pending ? <NeoumLoading size={24} label={thinking ? "Neoum is thinking" : "Neoum is responding"} /> : <Logo className="size-6" />}
        <span className="shrink-0 text-sm font-medium">Neoum</span>
        {hasDetails && <button type="button" aria-label={activity ? `${activity} details` : "Neoum reasoning details"} aria-expanded={open} aria-controls={panelId} onClick={() => setExpanded((value) => !value)} className={`flex min-h-6 min-w-0 items-center gap-1 rounded-md text-left text-sm text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send ${pending ? "" : "-ml-1.5"}`}>
          {activity && <span className={`min-w-0 truncate ${activity === "Thinking" ? "thinking-label" : ""}`} title={activity}>{activity}</span>}
          {open ? <FiChevronDown aria-hidden="true" className="shrink-0" /> : <FiChevronRight aria-hidden="true" className="shrink-0" />}
        </button>}
      </div>
      {hasDetails && <div id={panelId} hidden={!open} role="region" aria-label="AI reasoning" className="mt-2 rounded-xl border border-solid border-divider p-3 text-secondary">
        {duration != null && <p className="mb-2 text-sm font-medium leading-6">{pending ? "Working" : "Worked"} for {formatWorkedDuration(duration)}</p>}
        {steps.length > 0 ? <ol aria-label="Reasoning steps" className="max-h-72 overflow-y-auto overscroll-contain sm:max-h-80">{steps.map((step, index) => <ReasoningStepItem key={step.id} step={step} active={pending && index === steps.length - 1} />)}</ol> : <div tabIndex={open ? 0 : -1} aria-label="Reasoning text" role="region" className="max-h-72 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable] sm:max-h-80"><p className="text-xs leading-5 text-muted">{demo ? "This is a demo response; no provider reasoning is available." : pending ? "Waiting for reasoning from the provider…" : "This provider did not share reasoning for this response."}</p></div>}
      </div>}
    </div>
  );
}
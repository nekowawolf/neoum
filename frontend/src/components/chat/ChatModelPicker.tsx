"use client";

import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiChevronDown, FiPlay, FiRefreshCw, FiSearch } from "react-icons/fi";
import { toast } from "sonner";
import Dropdown from "@/components/ui/dropdown";
import { CHAT_MODELS, getThinkingOptions } from "@/constants/models";
import type { ThinkingLevel } from "@/types/chat";

interface ChatModelPickerProps {
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
  placement: "top" | "bottom";
  align?: "left" | "right";
}

export default function ChatModelPicker({ model, thinking, onModelChange, onThinkingChange, placement, align = "right" }: ChatModelPickerProps) {
  const selectedModel = CHAT_MODELS.find((item) => item.id === model) || CHAT_MODELS[0];
  const reduceMotion = useReducedMotion();

  return (
    <Dropdown label="Choose model and effort" placement={placement} align={align} className="model-picker" panelClassName="model-picker-panel" trigger={(open) => (
      <span className="flex max-w-40 items-center gap-1.5 mobile:gap-[5px]"><span className="min-w-0 truncate">{selectedModel.name}</span><motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduceMotion ? 0 : 0.2 }} className="inline-flex shrink-0"><FiChevronDown aria-hidden="true" /></motion.span></span>
    )}>
      {() => <ModelPickerContent model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} />}
    </Dropdown>
  );
}

function ModelPickerContent({ model, thinking, onModelChange, onThinkingChange }: Pick<ChatModelPickerProps, "model" | "thinking" | "onModelChange" | "onThinkingChange">) {
  const [query, setQuery] = useState("");
  const [showModels, setShowModels] = useState(false);
  const searchId = useId();
  const listId = useId();
  const reduceMotion = useReducedMotion();
  const selectedModel = CHAT_MODELS.find((item) => item.id === model) || CHAT_MODELS[0];
  const options = getThinkingOptions(selectedModel.id);
  const index = Math.max(0, options.findIndex((option) => option.value === thinking));
  const progress = index / (options.length - 1);
  const results = CHAT_MODELS.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="flex min-w-0 min-h-0 flex-1 flex-col">
      {/* Provider Actions Stay Informational Until an AI Provider Is Connected */}
      <div className="grid shrink-0 grid-cols-[32px_minmax(0,1fr)_32px] [align-items:start] gap-1">
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-8 !text-base" aria-label="Test API" title="Test API" onClick={() => toast.info(`Test API is unavailable for ${selectedModel.name}. Demo only — no AI provider is connected.`)}><FiPlay aria-hidden="true" /></button>
        <div className="min-w-0 text-center">
          <p className="text-send text-[18px] font-medium leading-7" aria-live="polite">{options[index].label}</p>
          <button type="button" className="model-name-toggle flex max-w-full items-center justify-center gap-1.5 mx-auto rounded-lg px-1.5 py-1 text-secondary text-[12px] hover:bg-hover" aria-label="Show model list" aria-expanded={showModels} aria-controls={showModels ? listId : undefined} title={selectedModel.name} onClick={() => { setShowModels((current) => !current); setQuery(""); }}><span className="truncate">{selectedModel.name}</span><FiChevronDown className={showModels ? "rotate-180" : ""} aria-hidden="true" /></button>
        </div>
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-8 !text-base" aria-label="Refresh models" title="Refresh models" onClick={() => toast.info("Refreshing models requires a connected AI provider. This demo uses a fixed model list.")}><FiRefreshCw aria-hidden="true" /></button>
      </div>

      {/* Native Stepped Range Keeps Pointer, Touch, and Arrow-Key Input Working */}
      <div className="model-thinking-slider">
        <motion.div className="model-thinking-fill" animate={{ width: `calc(${progress * 100}% + ${36 * (1 - progress)}px)` }} transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 450, damping: 32 }}><span className="model-thinking-thumb" /></motion.div>
        <div className="model-thinking-ticks" aria-hidden="true">{options.map((option) => <span key={option.value} />)}</div>
        <input type="range" aria-label="Effort level" aria-valuetext={options[index].label} min={0} max={options.length - 1} step={1} value={index} onChange={(event) => onThinkingChange(options[Number(event.target.value)].value)} />
      </div>
      <div className="model-thinking-labels flex shrink-0 justify-between px-[5px] pt-[7px] text-muted text-[10px]" aria-hidden="true">{options.map((option) => <span key={option.value} className={thinking === option.value ? "is-selected" : ""}>{option.label}</span>)}</div>

      {showModels && <div id={listId} className="flex min-h-0 flex-col mt-3 border-t border-solid border-divider pt-2.5">
        <div className="model-search-row flex shrink-0 items-center gap-2 border border-solid border-divider rounded-[999px] bg-background px-3 py-2 text-muted focus-within:border-send"><FiSearch aria-hidden="true" /><label className="sr-only" htmlFor={searchId}>Search models</label><input id={searchId} type="search" autoComplete="off" maxLength={100} placeholder="Search models..." value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <div className="min-h-0 max-h-[200px] overflow-x-hidden overflow-y-auto overscroll-contain mt-2 rounded-[10px] pr-1 [scrollbar-gutter:stable]" role="group" aria-label="Demo models">
          {results.map((item) => <button key={item.id} type="button" className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-[11px] text-left text-[13px] hover:bg-hover aria-pressed:bg-sidebar-active aria-pressed:text-accent" aria-pressed={model === item.id} title={item.name} onClick={() => { onModelChange(item.id); setShowModels(false); setQuery(""); }}><span className="min-w-0 flex-1 truncate">{item.name}</span>{model === item.id && <FiCheck className="shrink-0" aria-hidden="true" />}</button>)}
          {results.length === 0 && <p role="status" className="px-2 py-5 text-center text-[12px] text-muted">No models match your search.</p>}
        </div>
      </div>}
      <p className="shrink-0 pt-2.5 text-center text-[9px] text-muted">Demo only · No AI provider connected</p>
    </div>
  );
}
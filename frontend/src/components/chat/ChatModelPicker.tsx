"use client";

import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiChevronDown, FiPlay, FiRefreshCw, FiSearch, FiStar } from "react-icons/fi";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import Dropdown from "@/components/ui/dropdown";
import { CHAT_MODELS, getThinkingOptions } from "@/constants/models";
import type { ThinkingLevel } from "@/types/chat";
import { aiApi, type AIModel } from "@/lib/ai-api";
import { availableEfforts, effortLabel, selectedEffort } from "@/lib/ai-options";

interface ChatModelPickerProps {
  model: string;
  thinking: ThinkingLevel;
  onModelChange: (id: string) => void;
  onThinkingChange: (value: ThinkingLevel) => void;
  placement: "top" | "bottom";
  align?: "left" | "right";
  realAI?: boolean;
  models?: AIModel[];
  defaultModelId?: string | null;
  modelsLoading?: boolean;
  providerCount?: number;
  onSetDefault?: (id: string) => Promise<void>;
  onRefreshModels?: () => Promise<unknown>;
  onError?: (message: string) => void;
}

export default function ChatModelPicker({ model, thinking, onModelChange, onThinkingChange, placement, align = "right", realAI = false, models = [], defaultModelId = null, modelsLoading = false, providerCount = 0, onSetDefault, onRefreshModels, onError }: ChatModelPickerProps) {
  const selectedModel = realAI ? models.find((item) => item.id === model) : CHAT_MODELS.find((item) => item.id === model);
  const reduceMotion = useReducedMotion();

  return (
    <Dropdown label="Choose model and effort" placement={placement} align={align} className="model-picker" panelClassName="model-picker-panel" trigger={(open) => (
      <span className="flex max-w-40 items-center gap-1.5 mobile:gap-[5px]"><span className="min-w-0 truncate">{realAI && modelsLoading ? "Loading…" : selectedModel?.name || (realAI ? providerCount ? "Choose model" : "Add provider" : CHAT_MODELS[0].name)}</span><motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduceMotion ? 0 : 0.2 }} className="inline-flex shrink-0"><FiChevronDown aria-hidden="true" /></motion.span></span>
    )}>
      {() => <ModelPickerContent model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} realAI={realAI} models={models} defaultModelId={defaultModelId} modelsLoading={modelsLoading} providerCount={providerCount} onSetDefault={onSetDefault} onRefreshModels={onRefreshModels} onError={onError} />}
    </Dropdown>
  );
}

function ModelPickerContent({ model, thinking, onModelChange, onThinkingChange, realAI = false, models = [], defaultModelId = null, modelsLoading = false, providerCount = 0, onSetDefault, onRefreshModels, onError }: Pick<ChatModelPickerProps, "model" | "thinking" | "onModelChange" | "onThinkingChange" | "realAI" | "models" | "defaultModelId" | "modelsLoading" | "providerCount" | "onSetDefault" | "onRefreshModels" | "onError">) {
  const [query, setQuery] = useState("");
  const [showModels, setShowModels] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [savingDefault, setSavingDefault] = useState(false);
  const [testing, setTesting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const searchId = useId();
  const listId = useId();
  const reduceMotion = useReducedMotion();
  const selectedModel = realAI ? models.find((item) => item.id === model) : CHAT_MODELS.find((item) => item.id === model);
  const loading = refreshing || (realAI && modelsLoading);
  const levels = realAI && selectedModel && "reasoningEfforts" in selectedModel ? selectedModel.reasoningEfforts : [];
  const options = realAI
    ? availableEfforts(levels).map((value) => ({ value: value as ThinkingLevel, label: effortLabel(value) }))
    : getThinkingOptions(selectedModel?.id || CHAT_MODELS[0].id);
  const effort = realAI ? selectedEffort(levels, thinking) : thinking;
  const index = Math.max(0, options.findIndex((option) => option.value === effort));
  const progress = options.length > 1 ? index / (options.length - 1) : 0;
  const results = (realAI ? models : CHAT_MODELS)
    .filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((first, second) => Number(second.id === defaultModelId) - Number(first.id === defaultModelId));

  async function refreshModels() {
    if (!onRefreshModels) {
      setFeedback("Connect an OpenAI-compatible API in Settings to load models.");
      return;
    }
    setRefreshing(true);
    setFeedback("");
    try {
      const result = await onRefreshModels() as { errors?: { message: string }[] } | undefined;
      if (result?.errors?.length) throw new Error(result.errors.map((item) => item.message).join(" "));
      setFeedback("Available models refreshed.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Models could not be refreshed.";
      setFeedback(message);
      toast.error(message);
    } finally { setRefreshing(false); }
  }

  async function testModel() {
    if (!realAI) { toast.info("Not available in the demo. Run Neoum locally to test an API."); return; }
    if (!model) { onError?.("Connect an AI provider in Settings to test a model."); return; }
    setTesting(true);
    try {
      await aiApi.testModel(model, options[index]?.value || "");
      toast.success("API connection successful.");
    } catch (cause) {
      onError?.(cause instanceof Error ? cause.message : "The API test failed. Try again.");
    } finally { setTesting(false); }
  }

  async function chooseDefault(id: string) {
    if (!onSetDefault || id === defaultModelId || savingDefault || loading) return;
    setSavingDefault(true);
    try {
      await onSetDefault(id);
      onModelChange(id);
      setFeedback("Default model updated.");
    } catch (cause) { onError?.(cause instanceof Error ? cause.message : "Default model could not be saved."); }
    finally { setSavingDefault(false); }
  }

  return (
    <div className="flex min-w-0 min-h-0 flex-1 flex-col">
      {/* Model Selection and Provider Health Actions */}
      <div className="grid shrink-0 grid-cols-[32px_minmax(0,1fr)_32px] [align-items:start] gap-1">
        <button type="button" disabled={testing || loading || savingDefault || (realAI && !model)} className="icon-button inline-flex size-8 shrink-0 items-center justify-center rounded-full text-icon text-base hover:bg-hover disabled:opacity-40" aria-label="Test API" title="Test API · may use provider credits" onClick={() => void testModel()}>{testing ? <NeoumLoading size={20} label="Testing API connection" /> : <FiPlay aria-hidden="true" />}</button>
        <div className="min-w-0 text-center">
          <p className="text-send text-[18px] font-medium leading-7" aria-label="Thinking effort" aria-live="polite">{loading ? "Loading…" : options[index]?.label || "Default"}</p>
          <button type="button" className="model-name-toggle flex max-w-full items-center justify-center gap-1.5 mx-auto rounded-lg px-1.5 py-1 text-secondary text-[12px] hover:bg-hover" aria-label="Show model list" aria-expanded={showModels} aria-controls={showModels ? listId : undefined} title={selectedModel?.name || "Choose model"} onClick={() => { setShowModels((current) => !current); setQuery(""); }}><span className="truncate">{selectedModel?.name || (modelsLoading ? "Loading models…" : realAI ? "Choose model" : CHAT_MODELS[0].name)}</span><FiChevronDown className={showModels ? "rotate-180" : ""} aria-hidden="true" /></button>
        </div>
        <button type="button" disabled={testing || loading || savingDefault} className="icon-button inline-flex size-8 shrink-0 items-center justify-center rounded-full text-icon text-base hover:bg-hover disabled:opacity-40" aria-label="Refresh models" title="Refresh models" onClick={() => { if (realAI) void refreshModels(); else toast.info("Not available in the demo. Run Neoum locally to refresh models."); }}>{loading ? <NeoumLoading size={20} label="Refreshing models" /> : <FiRefreshCw aria-hidden="true" />}</button>
      </div>

      {/* Native Stepped Range Keeps Pointer, Touch, and Arrow-Key Input Working */}
      {options.length > 0 ? <><div className="model-thinking-slider">
        <motion.div className="model-thinking-fill" animate={{ width: `calc(${progress * 100}% + ${36 * (1 - progress)}px)` }} transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 450, damping: 32 }}><span className="model-thinking-thumb" /></motion.div>
        <div className="model-thinking-ticks" aria-hidden="true">{options.map((option) => <span key={option.value} />)}</div>
        <input type="range" disabled={testing || loading || options.length < 2} aria-label="Effort level" aria-valuetext={options[index]?.label} min={0} max={Math.max(0, options.length - 1)} step={1} value={index} onChange={(event) => onThinkingChange(options[Number(event.target.value)].value)} />
      </div>
      <div className="model-thinking-labels flex shrink-0 justify-between px-[5px] pt-[7px] text-muted text-[10px]" aria-hidden="true">{options.map((option) => <span key={option.value} className={effort === option.value ? "is-selected" : ""}>{option.label}</span>)}</div></> : <p className="mt-3 text-center text-[11px] text-muted">{loading ? "Loading models…" : "No adjustable effort for this model."}</p>}

      {showModels && <div id={listId} className="flex min-h-0 flex-col mt-3 border-t border-solid border-divider pt-2.5">
        <div className="model-search-row flex shrink-0 items-center gap-2 border border-solid border-divider rounded-[999px] bg-background px-3 py-2 text-muted focus-within:border-send"><FiSearch aria-hidden="true" /><label className="sr-only" htmlFor={searchId}>Search models</label><input id={searchId} type="search" autoComplete="off" maxLength={100} placeholder="Search models..." value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <div className="min-h-0 max-h-[200px] overflow-x-hidden overflow-y-auto overscroll-contain mt-2 rounded-[10px] pr-1 [scrollbar-gutter:stable]" role="group" aria-label={realAI ? "Connected provider models" : "Demo models"}>
          {results.map((item) => {
            const isDefault = realAI && defaultModelId === item.id;
            const isSelected = model === item.id;
            return <div key={item.id} className="flex items-center gap-1 rounded-[9px] pr-1 hover:bg-hover aria-pressed:bg-sidebar-active">
              <button type="button" disabled={loading || testing || savingDefault} className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-[11px] text-left text-[13px] disabled:opacity-50" aria-pressed={isSelected} title={"providerName" in item ? `${item.name} · ${item.providerName}` : item.name} onClick={() => { onModelChange(item.id); if (!realAI) { setShowModels(false); setQuery(""); } }}><span className="min-w-0 flex-1 truncate">{item.name}{"providerName" in item && <span className="ml-1 text-[10px] text-muted">· {item.providerName}</span>}</span>{isSelected && <FiCheck className="shrink-0" aria-hidden="true" />}{isDefault && <span className="shrink-0 rounded-full bg-stack-chip px-1.5 py-0.5 text-[9px] text-accent">Default</span>}</button>
              {realAI && <button type="button" disabled={isDefault || savingDefault || loading || testing} aria-label={isDefault ? "Default model" : `Set ${item.name} as default`} title={isDefault ? "Default model" : "Set as default"} onClick={() => void chooseDefault(item.id)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-secondary enabled:hover:bg-hover aria-pressed:text-send disabled:opacity-50" aria-pressed={isDefault}><FiStar className={isDefault ? "fill-current text-send" : ""} aria-hidden="true" /></button>}
            </div>;
          })}
          {results.length === 0 && <p role="status" className="px-2 py-5 text-center text-[12px] text-muted">{modelsLoading ? "Loading models…" : realAI && providerCount === 0 ? "Connect an AI provider in Settings to load models." : realAI ? "No models available. Check the provider connection." : "No models match your search."}</p>}
        </div>
      </div>}
      {feedback && <p className="pt-2 text-center text-xs text-secondary" role="status">{feedback}</p>}
      {realAI && !showModels && <p className="pt-2 text-center text-[10px] text-muted">{selectedModel && "providerName" in selectedModel ? selectedModel.providerName : `${providerCount} connected provider${providerCount === 1 ? "" : "s"}`}{defaultModelId === model ? " · Default" : ""}</p>}
      {!realAI && <p className="shrink-0 pt-2.5 text-center text-[9px] text-muted">Demo only · No AI provider connected</p>}
    </div>
  );
}
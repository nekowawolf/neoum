import type { ThinkingLevel } from "@/types/chat";

/* Demo Models & Reasoning Preferences */
export const CHAT_MODELS = [
  { id: "neoum-3.8", name: "Neoum-3.8", supportsMax: true },
  { id: "muse-wonder", name: "Muse Wonder", supportsMax: false },
  { id: "claude-opus-5.5", name: "Claude Opus 5.5", supportsMax: false },
  { id: "gemini-4-neon", name: "Gemini 4 Neon", supportsMax: false },
  { id: "kimi-k3.1-pro", name: "Kimi K3.1 Pro", supportsMax: false },
  { id: "glm-5.3", name: "GLM-5.3", supportsMax: false },
  { id: "deepseek-v4-pro", name: "DeepSeek-V4-Pro", supportsMax: false },
] as const;

export const THINKING_OPTIONS: { value: ThinkingLevel; label: string; description: string }[] = [
  { value: "light", label: "Light", description: "Keep it quick" },
  { value: "medium", label: "Medium", description: "Think it through" },
  { value: "high", label: "High", description: "Explore in depth" },
  { value: "max", label: "Max", description: "Use the highest demo effort level" },
];

export function getThinkingOptions(modelId: string) {
  return THINKING_OPTIONS.filter((option) => option.value !== "max" || CHAT_MODELS.find((model) => model.id === modelId)?.supportsMax);
}

/* Normalize Older Local History Without Discarding Its Conversations */
export function normalizeThinking(value: unknown): ThinkingLevel {
  if (value === "off") return "light";
  if (value === "extended") return "high";
  return THINKING_OPTIONS.find((option) => option.value === value)?.value || "medium";
}
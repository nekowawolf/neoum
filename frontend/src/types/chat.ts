export interface ChatAttachment {
  id: string;
  name: string;
  size: number;
  mimeType?: string;
  previewUrl?: string;
  previewWidth?: number;
  previewHeight?: number;
  stored?: boolean;
}

export interface ChatMessage {
  id: string;
  role?: "user" | "assistant";
  content: string;
  attachments: ChatAttachment[];
  model?: string;
  thinking?: ThinkingLevel;
  reasoning?: string;
  elapsedMs?: number | null;
  startedAt?: number;
  deepThink?: boolean;
  search?: boolean;
  stopped?: boolean;
  error?: boolean;
  createdAt?: string;
}

export type ThinkingLevel = "" | "light" | "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  pinned?: boolean;
  messages: ChatMessage[];
}
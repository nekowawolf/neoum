export interface ChatAttachment {
  id: string;
  name: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  role?: "user" | "assistant";
  content: string;
  attachments: ChatAttachment[];
  model?: string;
  thinking?: ThinkingLevel;
  deepThink?: boolean;
  search?: boolean;
}

export type ThinkingLevel = "light" | "medium" | "high" | "max";

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  pinned?: boolean;
  messages: ChatMessage[];
}
import type { ChatAttachment } from "@/types/chat";

export interface LibraryChat {
  id: string;
  title: string;
  fileCount: number;
  linkCount: number;
  sizeBytes: number;
}

export interface LibraryItem {
  id: string;
  kind: "file" | "link";
  title: string;
  url: string;
  createdAt: string;
  attachment: ChatAttachment | null;
}

export interface ChatLibrary {
  id: string;
  title: string;
  items: LibraryItem[];
}
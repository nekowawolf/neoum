"use client";

import type { ChatAttachment, ChatPermission, ChatSecureInput, Conversation } from "@/types/chat";
import type { ChatLibrary, LibraryChat } from "@/types/library";
import { getAttachmentFile } from "@/utils/attachmentFiles";

export interface AIProvider {
  id: string;
  name: string;
  baseUrl: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
  isDefault: boolean;
}

export interface Plugin {
  id: string;
  slug: string;
  name: string;
  description: string;
  version: string;
  sourceUrl: string;
  sourceCommit: string;
  sizeBytes: number;
  active: boolean;
  builtIn: boolean;
  createdAt: string;
}

export interface DiscoveredSkill {
  path: string;
  slug: string;
  name: string;
  description: string;
  compatible: boolean;
  reason: string;
  sizeBytes: number;
  fileCount: number;
  installed: boolean;
}

export interface SkillDiscovery {
  url: string;
  commit: string;
  skills: DiscoveredSkill[];
}

export type PluginImport = { url: string; commit: string; path: string } | { filename: string; content: string };

export type SSHAuthMethod = "key" | "agent" | "password" | "none";

export interface RemoteInput {
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: SSHAuthMethod;
  privateKey: string;
  passphrase: string;
  password: string;
  hostKey: string;
  active: boolean;
}

export interface RemoteConnection {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: SSHAuthMethod;
  hostKey: string;
  fingerprint: string;
  active: boolean;
  lastStatus: "unknown" | "verified" | "failed";
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SecureStoreItem {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecureStoreInput {
  name: string;
  secret: string;
}

export interface AIModel {
  id: string;
  providerId: string;
  providerName: string;
  name: string;
  reasoningEfforts: string[];
}

export interface AIModelsResponse {
  models: AIModel[];
  defaultModelId: string | null;
  errors: { providerId: string; message: string }[];
}

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
  defaultPassword: boolean;
  autoLockDays?: 3 | 6 | 12;
}

export interface AccessSettings {
  enabled: boolean;
  passwordChanged: boolean;
  autoLockDays: 3 | 6 | 12;
  availableAutoLockDays: (3 | 6 | 12)[];
}

export const AI_BACKEND_URL =
  process.env.NEXT_PUBLIC_NEOUM_BACKEND_URL?.trim().replace(/\/$/, "") ?? "";

export function isRealAIEnabled() {
  return Boolean(AI_BACKEND_URL);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!AI_BACKEND_URL) throw new Error("Connect Neoum to its self-hosted backend to continue.");
  let response: Response;
  try {
    response = await fetch(`${AI_BACKEND_URL}${path}`, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(path === "/api/models/test" ? 100_000 : path.startsWith("/api/plugins") ? 75_000 : 30_000),
      credentials: "include",
      headers: { ...(typeof init?.body === "string" ? { "Content-Type": "application/json" } : {}), ...init?.headers },
      cache: "no-store",
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "TimeoutError") throw new Error("The request took too long. Please try again.");
    if (init?.signal?.aborted) throw cause;
    throw new Error("Could not connect to the Neoum backend. Check that it is running.");
  }

  if (!response.ok) {
    if (response.status === 401 && path !== "/api/auth/status" && path !== "/api/auth/login") {
      window.dispatchEvent(new Event("neoum:authentication-required"));
    }
    const body = await response.json().catch(() => null) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string" ? body.detail : `The Neoum backend returned HTTP ${response.status}.`;
    throw new Error(detail);
  }
  return (response.status === 204 ? undefined : response.json()) as Promise<T>;
}

export const aiApi = {
  listPlugins: (signal?: AbortSignal) => request<Plugin[]>("/api/plugins", { signal }),
  discoverPlugins: (url: string) => request<SkillDiscovery>("/api/plugins/discover", { method: "POST", body: JSON.stringify({ url }) }),
  installPlugin: (input: PluginImport) => request<Plugin>("/api/plugins", { method: "POST", body: JSON.stringify(input) }),
  togglePlugin: (id: string, active: boolean) => request<Plugin>(`/api/plugins/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ active }) }),
  deletePlugin: (id: string) => request<void>(`/api/plugins/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listSecureStore: () => request<SecureStoreItem[]>("/api/secure-store"),
  getSecureInput: (id: string) => request<ChatSecureInput>(`/api/secure-store/inputs/${encodeURIComponent(id)}`),
  answerSecureInput: (id: string, input: { secret?: string; username?: string; cancel?: boolean }) => request<ChatSecureInput>(`/api/secure-store/inputs/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(input) }),
  addSecureStoreItem: (input: SecureStoreInput) => request<SecureStoreItem>("/api/secure-store", { method: "POST", body: JSON.stringify(input) }),
  updateSecureStoreItem: (id: string, input: { name: string; secret?: string }) => request<SecureStoreItem>(`/api/secure-store/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteSecureStoreItem: (id: string) => request<void>(`/api/secure-store/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listLibrary: (signal?: AbortSignal) => request<LibraryChat[]>("/api/library", { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : undefined }),
  getChatLibrary: (id: string, signal?: AbortSignal) => request<ChatLibrary>(`/api/library/${encodeURIComponent(id)}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : undefined }),
  removeLibraryItem: (chatId: string, itemId: string) => request<void>(`/api/library/${encodeURIComponent(chatId)}/items/${encodeURIComponent(itemId)}`, { method: "DELETE" }),
  getPermissionSettings: () => request<{ mode: "ask" | "full_access" }>("/api/permissions/settings"),
  updatePermissionSettings: (mode: "ask" | "full_access") => request<{ mode: "ask" | "full_access" }>("/api/permissions/settings", { method: "PATCH", body: JSON.stringify({ mode }) }),
  getPermission: (id: string) => request<ChatPermission>(`/api/permissions/${encodeURIComponent(id)}`),
  decidePermission: (id: string, decision: "approved" | "rejected") => request<ChatPermission>(`/api/permissions/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ decision }) }),
  uploadAttachment: async (attachment: ChatAttachment, signal: AbortSignal) => {
    if (attachment.stored) return attachment;
    const file = getAttachmentFile(attachment.id);
    if (!file) throw new Error(`The original file "${attachment.name}" is no longer available. Attach it again.`);
    return request<ChatAttachment>(`/api/attachments/${encodeURIComponent(attachment.id)}?name=${encodeURIComponent(attachment.name)}`, {
      method: "PUT", body: file, signal, headers: { "Content-Type": file.type || "application/octet-stream" },
    });
  },
  getAttachment: async (attachment: ChatAttachment): Promise<File> => {
    const response = await fetch(`${AI_BACKEND_URL}/api/attachments/${encodeURIComponent(attachment.id)}`, {
      credentials: "include", cache: "no-store", signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 401) window.dispatchEvent(new Event("neoum:authentication-required"));
    if (!response.ok) throw new Error("The attachment could not be downloaded. Try again.");
    return new File([await response.blob()], attachment.name, { type: attachment.mimeType || "application/octet-stream" });
  },
  getAuthStatus: () => request<AuthStatus>("/api/auth/status"),
  refreshSession: () => request<{ ok: boolean }>("/api/auth/activity", { method: "POST" }),
  login: (password: string) => request<{ ok: boolean }>("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  getAccessSettings: () => request<AccessSettings>("/api/auth/settings"),
  updateAutoLock: (autoLockDays: 3 | 6 | 12) => request<{ autoLockDays: 3 | 6 | 12 }>("/api/auth/settings", { method: "PATCH", body: JSON.stringify({ autoLockDays }) }),
  changePassword: (currentPassword: string, newPassword: string) => request<{ ok: boolean }>("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }),
  listRemotes: (signal?: AbortSignal) => request<RemoteConnection[]>("/api/remotes", { signal }),
  inspectRemoteHost: (host: string, port: number) => request<{ hostKey: string; fingerprint: string }>("/api/remotes/host-key", { method: "POST", body: JSON.stringify({ host, port }) }),
  addRemote: (input: RemoteInput) => request<RemoteConnection>("/api/remotes", { method: "POST", body: JSON.stringify(input) }),
  editRemote: (id: string, input: RemoteInput) => request<RemoteConnection>(`/api/remotes/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) }),
  toggleRemote: (id: string, active: boolean) => request<RemoteConnection>(`/api/remotes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ active }) }),
  testRemote: (id: string) => request<{ ok: boolean; message: string }>(`/api/remotes/${encodeURIComponent(id)}/test`, { method: "POST" }),
  deleteRemote: (id: string) => request<void>(`/api/remotes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listProviders: () => request<AIProvider[]>("/api/providers"),
  addProvider: (input: { name: string; baseUrl: string; apiKey: string }) =>
    request<AIProvider>("/api/providers", { method: "POST", body: JSON.stringify(input) }),
  deleteProvider: (id: string) => request<void>(`/api/providers/${encodeURIComponent(id)}`, { method: "DELETE" }),
  validateProvider: (input: { name: string; baseUrl: string; apiKey: string }) => request<{ ok: boolean }>("/api/providers/validate", { method: "POST", body: JSON.stringify(input) }),
  updateProvider: (id: string, update: { active?: boolean; name?: string; baseUrl?: string; apiKey?: string }) => request<AIProvider>(`/api/providers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(update) }),
  setDefaultProvider: (providerId: string) => request<void>("/api/providers/default", { method: "PUT", body: JSON.stringify({ providerId }) }),
  testModel: (modelId: string, reasoningEffort: string) => request<{ ok: boolean }>("/api/models/test", { method: "POST", body: JSON.stringify({ modelId, reasoningEffort }) }),
  listModels: (signal?: AbortSignal) => request<AIModelsResponse>("/api/models", { signal }),
  setDefaultModel: (modelId: string) =>
    request<void>("/api/models/default", { method: "PUT", body: JSON.stringify({ modelId }) }),
  listConversations: () => request<Conversation[]>("/api/conversations"),
  deleteConversation: (id: string) => request<void>(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteAllConversations: () => request<void>("/api/conversations", { method: "DELETE" }),
  updateConversation: (id: string, update: { title?: string; pinned?: boolean }) =>
    request<Conversation>(`/api/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(update) }),
  editMessage: (conversationId: string, messageId: string, content: string, attachmentIds: string[], signal?: AbortSignal) =>
    request<Conversation>(`/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`, { method: "PUT", body: JSON.stringify({ content, attachmentIds }), signal }),
  generateTitle: (conversationId: string, modelId: string) =>
    request<{ title: string }>(`/api/conversations/${encodeURIComponent(conversationId)}/title`, { method: "POST", body: JSON.stringify({ modelId }) }),
  sendMessage: async (input: { conversationId: string | null; userMessageId: string; assistantMessageId: string; content: string; attachmentIds: string[]; modelId: string; reasoningEffort: string }, signal: AbortSignal) => {
    const response = await fetch(`${AI_BACKEND_URL}/api/chat`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(input),
      signal,
    });
    if (response.status === 401) window.dispatchEvent(new Event("neoum:authentication-required"));
    return response;
  },
};

export function readSseEvent(block: string): { type: string; [key: string]: unknown } | null {
  const data = block.split("\n").find((line) => line.startsWith("data:"))?.slice(5).trim();
  if (!data) return null;
  try {
    const parsed: unknown = JSON.parse(data);
    return parsed && typeof parsed === "object" && "type" in parsed && typeof parsed.type === "string"
      ? parsed as { type: string; [key: string]: unknown }
      : null;
  } catch {
    return null;
  }
}
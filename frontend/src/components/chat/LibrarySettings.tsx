"use client";

import { useEffect, useRef, useState } from "react";
import { FiArrowLeft, FiChevronRight, FiDownload, FiExternalLink, FiFile, FiFolder, FiLink, FiRefreshCw, FiTrash2 } from "react-icons/fi";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import Dialog from "@/components/ui/dialog";
import { aiApi } from "@/lib/ai-api";
import type { Conversation } from "@/types/chat";
import type { ChatLibrary, LibraryChat, LibraryItem } from "@/types/library";
import { formatFileSize, getFileExtension } from "@/utils/attachments";

interface Props {
  demo: boolean;
  active: boolean;
  conversations: Conversation[];
}

const iconClass = "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-secondary enabled:hover:bg-hover disabled:opacity-40";
const actionClass = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40";

function sourceUrl(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export default function LibrarySettings({ demo, active, conversations }: Props) {
  const [chats, setChats] = useState<LibraryChat[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ChatLibrary>>({});
  const [category, setCategory] = useState<"file" | "link">("file");
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState<{ id: string; message: string } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ chatId: string; item: LibraryItem } | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const listVersion = useRef(0);
  const detailVersion = useRef(0);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const backRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const chatIds = conversations.map(chat => chat.id).join(",");

  /* Keep Cached Views During Navigation; Revalidate Independently While Visible. */
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (demo || !active || busy) return;
    const controller = new AbortController();
    const version = ++listVersion.current;
    void aiApi.listLibrary(controller.signal).then(saved => {
      if (controller.signal.aborted || version !== listVersion.current) return;
      setChats(saved); setListError("");
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted && version === listVersion.current) setListError(cause instanceof Error ? cause.message : "Library could not be loaded.");
    });
    return () => controller.abort();
  }, [demo, active, refreshKey, chatIds, busy]);

  useEffect(() => {
    if (demo || !active || !selectedId || busy) return;
    const controller = new AbortController();
    const version = ++detailVersion.current;
    void aiApi.getChatLibrary(selectedId, controller.signal).then(saved => {
      if (controller.signal.aborted || version !== detailVersion.current) return;
      setDetails(current => ({ ...current, [saved.id]: saved })); setDetailError(null);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted && version === detailVersion.current) setDetailError({ id: selectedId, message: cause instanceof Error ? cause.message : "Library could not be loaded." });
    });
    return () => controller.abort();
  }, [demo, active, selectedId, refreshKey, chatIds, busy]);

  useEffect(() => {
    if (demo || !active) return;
    const refresh = () => setRefreshKey(value => value + 1);
    window.addEventListener("neoum:library-updated", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("neoum:library-updated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [demo, active]);

  useEffect(() => {
    if (active && selectedId) backRef.current?.focus();
  }, [active, selectedId]);

  const selectedChat = conversations.find(chat => chat.id === selectedId);
  const detail = selectedChat && selectedId ? details[selectedId] : undefined;
  const error = selectedChat && selectedId ? detailError?.id === selectedId ? detailError.message : "" : listError;
  const pendingKey = !demo && active && !error && (selectedChat ? !detail : chats === null) ? selectedChat?.id || "chats" : null;
  const loading = pendingKey !== null;

  /* Fast Requests Never Flash a Spinner; Cached Content Stays Visible During Refresh. */
  useEffect(() => {
    if (!pendingKey) return;
    const timer = window.setTimeout(() => setLoadingKey(pendingKey), 200);
    return () => { window.clearTimeout(timer); setLoadingKey(null); };
  }, [pendingKey]);

  const demoChats: LibraryChat[] = demo ? conversations.map(chat => ({
    id: chat.id, title: chat.title,
    fileCount: chat.messages.filter(message => message.role === "assistant").reduce((count, message) => count + message.attachments.length, 0),
    linkCount: 0,
    sizeBytes: new Blob([JSON.stringify(chat)]).size + chat.messages.reduce((total, message) => total + message.attachments.reduce((size, file) => size + file.size, 0), 0),
  })) : [];
  const visibleChats = (demo ? demoChats : chats || []).filter(chat => conversations.some(item => item.id === chat.id));
  const demoItems: LibraryItem[] = demo && selectedChat ? selectedChat.messages.filter(message => message.role === "assistant").flatMap(message => message.attachments.map(file => ({
    id: `file-${file.id}`, kind: "file" as const, title: file.name, url: "", createdAt: message.createdAt || "", attachment: file,
  }))) : [];
  const items = (demo ? demoItems : detail?.id === selectedId ? detail.items : []).filter(item => item.kind === category);

  function back() {
    const previous = selectedId;
    setSelectedId(null);
    requestAnimationFrame(() => { if (previous) cardRefs.current.get(previous)?.focus(); });
  }

  function closeDelete() {
    if (busy) return;
    setDeleteTarget(null); setDeleteError("");
    requestAnimationFrame(() => deleteTrigger.current?.focus());
  }

  async function remove() {
    if (!deleteTarget || busy) return;
    if (demo) { closeDelete(); toast.info("Not available in the demo. Run Neoum locally to manage Library items."); return; }
    const { chatId, item } = deleteTarget;
    setBusy(item.id);
    setDeleteError("");
    listVersion.current += 1;
    detailVersion.current += 1;
    try {
      await aiApi.removeLibraryItem(chatId, item.id);
      if (!mounted.current) return;
      setDetails(current => {
        const saved = current[chatId];
        return saved ? { ...current, [chatId]: { ...saved, items: saved.items.filter(entry => entry.id !== item.id) } } : current;
      });
      setDeleteTarget(null);
      requestAnimationFrame(() => backRef.current?.focus());
      setRefreshKey(value => value + 1);
      toast.success("Removed from Library.");
    } catch (cause) {
      if (mounted.current) setDeleteError(cause instanceof Error ? cause.message : "Item could not be removed.");
    } finally { if (mounted.current) setBusy(""); }
  }

  async function download(item: LibraryItem) {
    if (demo) { toast.info("Not available in the demo. Run Neoum locally to download Library files."); return; }
    if (!item.attachment || busy) return;
    setBusy(item.id);
    try {
      const file = await aiApi.getAttachment(item.attachment);
      if (!mounted.current) return;
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = item.attachment.name;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "File could not be downloaded.");
    } finally { if (mounted.current) setBusy(""); }
  }

  return <section aria-label="Library" aria-busy={loading} className="space-y-5">
    {selectedId && selectedChat ? <>
      <div className="flex min-w-0 items-center gap-3">
        <button ref={backRef} type="button" className={`${iconClass} -ml-2`} onClick={back} aria-label="Back to Library chats" title="Back"><FiArrowLeft aria-hidden="true" /></button>
        <h3 className="min-w-0 flex-1 truncate text-sm text-secondary" title={selectedChat.title}>{selectedChat.title}</h3>
      </div>
      <div className="flex gap-2" role="group" aria-label="Library category">
        {([{ id: "file", label: "Files", icon: FiFile }, { id: "link", label: "Links", icon: FiLink }] as const).map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-solid border-divider px-4 py-2 text-sm text-secondary hover:bg-hover aria-pressed:border-accent aria-pressed:bg-stack-chip aria-pressed:text-primary"><Icon aria-hidden="true" />{label}</button>)}
      </div>
      {!loading && !error && items.length === 0 && <p className="py-6 text-center text-xs text-muted">{category === "file" ? "No saved files." : "No saved links."}</p>}
      <ul aria-label={category === "file" ? "Saved files" : "Saved links"} className="space-y-3">
        {items.map(item => {
          const url = sourceUrl(item.url);
          return <li key={item.id} className="flex min-w-0 items-center gap-3 rounded-2xl border border-solid border-divider p-3.5 mobile:gap-2 mobile:p-3">
            {item.kind === "file" ? <FiFile aria-hidden="true" className="shrink-0 text-xl text-secondary" /> : <FiLink aria-hidden="true" className="shrink-0 text-xl text-secondary" />}
            <div className="min-w-0 flex-1">
              {item.kind === "link" && url ? <a href={url.href} target="_blank" rel="noopener noreferrer" className="block truncate rounded text-sm font-medium hover:underline" title={item.title}>{item.title}</a> : <p className="truncate text-sm font-medium" title={item.attachment?.name || item.title}>{item.attachment?.name || item.title}</p>}
              <p className="mt-1 truncate text-[11px] text-muted">{item.attachment ? `${getFileExtension(item.attachment.name).toUpperCase() || "FILE"} · ${formatFileSize(item.attachment.size)}` : url?.hostname || "Source"}</p>
            </div>
            <div className="flex shrink-0 gap-0.5">
              {item.attachment && <button type="button" disabled={!!busy} className={iconClass} aria-label={`Download ${item.attachment.name}`} title="Download" onClick={() => void download(item)}><FiDownload aria-hidden="true" /></button>}
              {url && <a href={url.href} target="_blank" rel="noopener noreferrer" className={iconClass} aria-label={`Open source for ${item.title} (opens in a new tab)`} title="Open source"><FiExternalLink aria-hidden="true" /></a>}
              <button type="button" disabled={!!busy} className={iconClass} aria-label={`Remove ${item.title} from Library`} title="Remove from Library" aria-haspopup="dialog" onClick={event => { if (!selectedId) return; deleteTrigger.current = event.currentTarget; setDeleteError(""); setDeleteTarget({ chatId: selectedId, item }); }}><FiTrash2 aria-hidden="true" /></button>
            </div>
          </li>;
        })}
      </ul>
    </> : <>
      <h3 className="text-sm text-secondary">Chats</h3>
      <ul aria-label="Chat libraries" className="grid grid-cols-2 gap-3 mobile:gap-2">
        {visibleChats.map(chat => {
          const title = conversations.find(item => item.id === chat.id)?.title || chat.title;
          return <li key={chat.id} className="min-w-0"><button ref={element => { if (element) cardRefs.current.set(chat.id, element); else cardRefs.current.delete(chat.id); }} type="button" onClick={() => { setCategory("file"); setSelectedId(chat.id); }} className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-solid border-divider p-4 text-left hover:bg-hover mobile:p-3">
            <span className="flex w-full items-center justify-between text-secondary"><FiFolder aria-hidden="true" className="text-lg" /><FiChevronRight aria-hidden="true" /></span>
            <span className="block w-full truncate text-sm font-medium" title={title}>{title}</span>
            <span className="text-[11px] leading-5 text-muted">{chat.fileCount} files · {chat.linkCount} links<span className="block" title="Approximate stored chat data, including messages and attachments">{formatFileSize(chat.sizeBytes)} total</span></span>
          </button></li>;
        })}
      </ul>
      {!loading && !error && visibleChats.length === 0 && <p className="py-6 text-center text-xs text-muted">No chats yet.</p>}
    </>}
    {loading && loadingKey === pendingKey && <p role="status" className="flex items-center gap-2 text-xs text-muted"><NeoumLoading size={18} label="Loading Library" />Loading Library…</p>}
    {error && <div className="space-y-3"><p role="alert" className="text-xs leading-5 danger-text">{error}</p><button type="button" onClick={() => { setListError(""); setDetailError(null); setRefreshKey(value => value + 1); }} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-solid border-divider px-4 py-2 text-sm hover:bg-hover"><FiRefreshCw aria-hidden="true" />Retry</button></div>}
    {deleteTarget && <Dialog open onClose={closeDelete} title={deleteTarget.item.kind === "file" ? "Remove file from Library" : "Remove link from Library"} id="remove-library-item" role="alertdialog" describedBy="remove-library-item-description" className="inset-4 m-auto w-[420px]" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">{deleteTarget.item.kind === "file" ? "Remove file from Library" : "Remove link from Library"}</div>}>
      <div className="p-6 pt-3" onKeyDownCapture={event => { if (event.key === "Escape") { event.stopPropagation(); if (busy) event.preventDefault(); } }}>
        <p id="remove-library-item-description" className="text-sm leading-6 text-secondary"><span className="break-words font-medium">{deleteTarget.item.attachment?.name || deleteTarget.item.title}</span> will be removed from this chat&apos;s Library. {deleteTarget.item.kind === "file" ? "The file will remain available in the chat." : "Your chat messages and the original website will not be affected."}</p>
        {deleteError && <p role="alert" className="mt-3 text-xs leading-5 danger-text">{deleteError}</p>}
        <div className="mt-7 flex justify-end gap-3">
          <button autoFocus type="button" disabled={!!busy} className={actionClass} onClick={closeDelete}>Cancel</button>
          <button type="button" disabled={!!busy} className={`${actionClass} danger-action inline-flex items-center gap-2`} onClick={() => void remove()}>{busy && <NeoumLoading size={18} label="Removing Library item" />}{busy ? "Removing…" : "Remove"}</button>
        </div>
      </div>
    </Dialog>}
  </section>;
}
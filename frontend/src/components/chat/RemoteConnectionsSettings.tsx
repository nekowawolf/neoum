"use client";

import { useRef, useState } from "react";
import { FiPlus, FiRefreshCw, FiServer, FiTrash2 } from "react-icons/fi";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import Dialog from "@/components/ui/dialog";
import RemoteConnectionForm from "@/components/chat/RemoteConnectionForm";
import { useRemoteConnections } from "@/hooks/useRemoteConnections";
import type { RemoteConnection } from "@/lib/ai-api";

const actionClass = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-4 py-2 text-sm enabled:hover:bg-hover disabled:opacity-40";
const iconClass = "inline-flex size-8 items-center justify-center rounded-full text-secondary enabled:hover:bg-hover disabled:opacity-40";
const authLabels = { key: "Private key", agent: "Backend keys / agent", password: "Password", none: "Username token / no credentials" };

export default function RemoteConnectionsSettings({ demo = false }: { demo?: boolean }) {
  const remotes = useRemoteConnections();
  const [form, setForm] = useState<"new" | RemoteConnection | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RemoteConnection | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const atLimit = remotes.connections.length >= 6;

  async function change(id: string, operation: () => Promise<void>, success?: string) {
    if (busy) return;
    setBusy(id); setError("");
    try { await operation(); if (success) toast.success(success); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update this connection."); }
    finally { setBusy(""); }
  }

  function closeDelete() {
    if (busy) return;
    setDeleteTarget(null);
    requestAnimationFrame(() => deleteTrigger.current?.focus());
  }

  async function remove() {
    if (!deleteTarget || busy) return;
    await change(deleteTarget.id, async () => {
      await remotes.remove(deleteTarget.id);
      if (form !== "new" && form?.id === deleteTarget.id) setForm(null);
      setDeleteTarget(null);
    }, "Remote connection deleted.");
  }

  return <section aria-label="Remote Connections" className="space-y-5">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm text-secondary">SSH servers</h3><span className="text-xs text-muted">{remotes.connections.length} / 6</span></div>
    <div className="grid grid-cols-2 gap-3 mobile:gap-2"><button type="button" disabled={atLimit || remotes.loading || !!busy || !!form} aria-expanded={!!form} aria-controls="remote-connection-form" onClick={() => { setForm("new"); setError(""); }} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-solid border-divider px-2 py-3 text-secondary enabled:hover:bg-hover disabled:opacity-40"><FiPlus className="text-xl" aria-hidden="true" /><span className="text-center text-[13px] mobile:text-xs">SSH connection</span></button><button type="button" disabled className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-solid border-divider px-2 py-3 text-muted"><span className="text-center text-[13px] mobile:text-xs">MCP</span><span className="text-[10px]">Coming soon</span></button></div>
    {atLimit && <p role="status" className="text-xs text-secondary">Connection limit reached. Remove a server to add another.</p>}
    {form && <RemoteConnectionForm key={form === "new" ? "new" : form.id} demo={demo} connection={form === "new" ? undefined : form} onSave={remotes.save} onClose={() => setForm(null)} />}
    {remotes.loading && <p role="status" className="text-xs text-muted">Loading remote connections…</p>}
    {!remotes.loading && remotes.connections.length === 0 && <p className="py-3 text-center text-xs text-muted">No SSH servers connected.</p>}
    <ul aria-label="Saved SSH connections" className="grid grid-cols-2 gap-3 mobile:gap-2">{remotes.connections.map((remote) => <li key={remote.id} className="flex min-w-0 flex-col rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex flex-wrap items-center justify-between gap-1"><FiServer className="text-secondary" aria-hidden="true" /><div className="flex items-center gap-0.5"><button type="button" disabled={!!busy || !!form} onClick={() => { setForm(remote); setError(""); }} aria-label={`Edit ${remote.name}`} title="Edit connection" className={iconClass}><VscEdit aria-hidden="true" /></button><button type="button" disabled={!!busy || !!form} onClick={(event) => { deleteTrigger.current = event.currentTarget; setDeleteTarget(remote); setError(""); }} aria-label={`Delete ${remote.name}`} title="Delete connection" className={iconClass}><FiTrash2 aria-hidden="true" /></button></div></div>
      <h4 className="mt-3 truncate text-sm font-medium" title={remote.name}>{remote.name}</h4><p className="mt-1 truncate text-[11px] text-muted" title={`${remote.host}:${remote.port}`}>{remote.host}:{remote.port}</p><p className="mt-1 text-[11px] leading-5 text-muted">{authLabels[remote.authMethod]}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className={`text-[11px] ${remote.lastStatus === "failed" ? "danger-text" : "text-secondary"}`}>{remote.lastStatus === "verified" ? "Last check passed" : remote.lastStatus === "failed" ? "Last check failed" : "Not checked"}</span><button type="button" disabled={!!busy || !!form} onClick={() => void change(remote.id, () => remotes.test(remote.id), "SSH connection verified.")} aria-label={`Test ${remote.name}`} className={`${iconClass} !w-auto gap-1.5 !px-2 text-[11px]`}>{busy === remote.id ? <NeoumLoading size={16} label="Testing SSH connection" /> : <FiRefreshCw aria-hidden="true" />}Test</button></div>
      {remote.lastCheckedAt && <p className="mt-1 text-[10px] leading-5 text-muted">Checked {new Date(remote.lastCheckedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>}
      <div className="mt-auto flex items-center justify-between gap-2 pt-4"><span className="text-[11px] text-secondary">Agent access {remote.active ? "on" : "off"}</span><button type="button" role="switch" aria-checked={remote.active} aria-label={`Allow agent access to ${remote.name}`} disabled={!!busy || !!form} onClick={() => void change(remote.id, () => remotes.toggle(remote.id, !remote.active))} className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border border-solid border-divider transition-colors disabled:opacity-40 ${remote.active ? "bg-send" : "bg-hover"}`}><span className={`size-4 rounded-full bg-white shadow-sm transition-transform ${remote.active ? "translate-x-5" : "translate-x-1"}`} /></button></div>
    </li>)}</ul>
    {(error || remotes.error) && <div className="space-y-2"><p role="alert" className="text-xs leading-5 danger-text">{error || remotes.error}</p>{remotes.error && <button type="button" disabled={!!busy} onClick={() => void change("refresh", remotes.refresh)} className={actionClass}>Retry</button>}</div>}
    {deleteTarget && <Dialog open onClose={closeDelete} title="Delete remote connection" id="delete-remote-connection" role="alertdialog" describedBy="delete-remote-description" className="inset-4 m-auto w-[420px]" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete remote connection</div>}>
      <div className="p-6 pt-3"><p id="delete-remote-description" className="text-sm leading-6 text-secondary">{deleteTarget.name} and its saved credentials will be deleted from Neoum. The remote VM and its files will not be deleted. Commands already running on the server may continue.</p>{error && <p role="alert" className="mt-3 text-xs danger-text">{error}</p>}<div className="mt-7 flex justify-end gap-3"><button autoFocus type="button" disabled={!!busy} className={actionClass} onClick={closeDelete}>Cancel</button><button type="button" disabled={!!busy} className={`${actionClass} danger-action`} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete connection"}</button></div></div>
    </Dialog>}
  </section>;
}
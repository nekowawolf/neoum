"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FiKey, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import Dialog from "@/components/ui/dialog";
import NeoumLoading from "@/components/ui/neoumloading";
import { aiApi, isRealAIEnabled, type SecureStoreInput, type SecureStoreItem } from "@/lib/ai-api";

const INPUT = "mt-2 block min-h-11 w-full rounded-xl border border-solid border-divider bg-background px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
const ACTION = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40";
const ICON = "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-secondary enabled:hover:bg-hover disabled:opacity-40";
const EMPTY: SecureStoreInput = { name: "", secret: "" };

export default function SecureStoreSettings({ demo = false }: { demo?: boolean }) {
  const enabled = isRealAIEnabled() && !demo;
  const [items, setItems] = useState<SecureStoreItem[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SecureStoreItem | null>(null);
  const [input, setInput] = useState<SecureStoreInput>(EMPTY);
  const [deleteTarget, setDeleteTarget] = useState<SecureStoreItem | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const editTrigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    function load() {
      void aiApi.listSecureStore().then(result => { if (active) setItems(result); })
        .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Secure Store could not be loaded."); })
        .finally(() => { if (active) setLoading(false); });
    }
    load();
    window.addEventListener("neoum:secure-store-updated", load);
    return () => { active = false; window.removeEventListener("neoum:secure-store-updated", load); };
  }, [enabled]);

  function resetForm() {
    setFormOpen(false); setEditTarget(null); setInput(EMPTY); setError("");
    requestAnimationFrame(() => editTrigger.current?.focus());
  }

  function canManageSecrets() {
    // Demo actions stay clickable, but never collect or persist credentials.
    if (!enabled) toast.info("Not available in the demo. Run Neoum locally to use Secure Store.");
    return enabled;
  }

  function openForm(item?: SecureStoreItem) {
    if (!canManageSecrets()) return;
    setEditTarget(item ?? null);
    // Never fetch or prefill the saved secret when editing metadata.
    setInput(item ? { name: item.name, secret: "" } : EMPTY); setError(""); setFormOpen(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageSecrets()) return;
    if (saving) return;
    setSaving(true); setError("");
    try {
      const name = input.name.trim();
      const item = editTarget
        ? await aiApi.updateSecureStoreItem(editTarget.id, { name, ...(input.secret ? { secret: input.secret } : {}) })
        : await aiApi.addSecureStoreItem({ ...input, name });
      setItems(current => [...current.filter(entry => entry.id !== item.id), item].sort((a, b) => a.name.localeCompare(b.name)));
      resetForm();
      toast.success(editTarget ? "Secret updated." : "Secret saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Secure Store item could not be saved.");
    } finally { setSaving(false); }
  }

  function closeDelete() {
    if (busy) return;
    setDeleteTarget(null); setDeleteError("");
    requestAnimationFrame(() => deleteTrigger.current?.focus());
  }

  async function remove() {
    if (!canManageSecrets()) return;
    if (!deleteTarget || busy) return;
    setBusy(deleteTarget.id); setDeleteError("");
    try {
      await aiApi.deleteSecureStoreItem(deleteTarget.id);
      setItems(current => current.filter(item => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success("Secure Store item deleted.");
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Secure Store item could not be deleted.");
    } finally { setBusy(""); }
  }

  return <section aria-label="Secure Store" className="space-y-5">
    <div><h3 className="text-sm text-secondary">Saved secrets</h3><p className="mt-2 text-xs leading-5 text-muted">AI sees the name, never the secret.</p></div>

    {!loading && items.length === 0 && !formOpen && <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-divider py-8 text-muted"><FiKey aria-hidden="true" className="text-2xl" /><p className="text-xs">No secrets saved yet.</p></div>}
    <ul aria-label="Saved Secure Store items" className="grid grid-cols-2 gap-3 mobile:gap-2">{items.map(item => <li key={item.id} className="min-w-0 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between gap-1">
        <FiKey aria-hidden="true" className="shrink-0 text-lg text-secondary" />
        <div className="flex shrink-0 gap-0.5">
          <button type="button" disabled={!!busy || formOpen} className={ICON} aria-label={`Edit ${item.name}`} title="Edit secret" onClick={event => { editTrigger.current = event.currentTarget; openForm(item); }}><VscEdit aria-hidden="true" /></button>
          <button type="button" disabled={!!busy || formOpen} className={ICON} aria-label={`Delete ${item.name}`} title="Delete secret" aria-haspopup="dialog" onClick={event => { if (!canManageSecrets()) return; deleteTrigger.current = event.currentTarget; setDeleteError(""); setDeleteTarget(item); }}><FiTrash2 aria-hidden="true" /></button>
        </div>
      </div>
      <h4 className="mt-3 truncate text-sm font-medium" title={item.name}>{item.name}</h4>
    </li>)}</ul>
    {loading && <p role="status" className="text-xs text-muted">Loading Secure Store…</p>}
    {error && !formOpen && <p role="alert" className="text-xs leading-5 danger-text">{error}</p>}

    {formOpen && <form id="secure-store-form" onSubmit={event => void save(event)} className="space-y-4 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between gap-3"><h4 className="text-sm text-secondary">{editTarget ? "Edit secret" : "New secret"}</h4><button type="button" disabled={saving} onClick={resetForm} aria-label="Close secret form" className="inline-flex size-8 items-center justify-center rounded-full hover:bg-hover disabled:opacity-40"><FiX aria-hidden="true" /></button></div>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <label className="block text-xs text-secondary">Name<input autoFocus required maxLength={80} value={input.name} onChange={event => setInput(current => ({ ...current, name: event.target.value }))} placeholder="Item name" className={INPUT} /></label>
        <label className="block text-xs text-secondary">Secret<input required={!editTarget} type="password" autoComplete="new-password" maxLength={8192} value={input.secret} onChange={event => setInput(current => ({ ...current, secret: event.target.value }))} placeholder={editTarget ? "Leave blank to keep current secret" : "Password, API key, or token"} className={INPUT} /></label>
      </fieldset>
        <p className="text-xs leading-5 text-muted">Encrypted and hidden after saving.</p>
        {error && <p role="alert" className="text-xs leading-5 danger-text">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={resetForm} className={ACTION}>Cancel</button><button type="submit" disabled={saving} className={`${ACTION} inline-flex items-center gap-2`}>{saving && <NeoumLoading size={18} label="Saving secret" />}{saving ? "Saving…" : "Save"}</button></div>
      </form>}
    {!formOpen && <div className="flex justify-end"><button type="button" disabled={enabled && (loading || items.length >= 100 || !!busy)} aria-expanded={formOpen} aria-controls="secure-store-form" onClick={() => { editTrigger.current = null; openForm(); }} className={`${ACTION} inline-flex items-center gap-2`}><FiPlus aria-hidden="true" />Add item</button></div>}

    {deleteTarget && <Dialog open onClose={closeDelete} title="Delete Secure Store item" id="secure-store-delete" role="alertdialog" describedBy="secure-store-delete-description" className="inset-4 m-auto w-[420px]" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete Secure Store item</div>}>
      <div className="p-6 pt-3" onKeyDownCapture={event => { if (event.key === "Escape") { event.stopPropagation(); if (busy) event.preventDefault(); } }}>
        <p id="secure-store-delete-description" className="text-sm leading-6 text-secondary">Delete <span className="break-words font-medium">{deleteTarget.name}</span> and its encrypted credential? This item will no longer be available to the AI.</p>
        {deleteError && <p role="alert" className="mt-3 text-xs leading-5 danger-text">{deleteError}</p>}
        <div className="mt-7 flex justify-end gap-3">
          <button autoFocus type="button" disabled={!!busy} onClick={closeDelete} className={ACTION}>Cancel</button>
          <button type="button" disabled={!!busy} onClick={() => void remove()} className={`${ACTION} danger-action inline-flex items-center gap-2`}>{busy && <NeoumLoading size={18} label="Deleting secret" />}{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </div>
    </Dialog>}
  </section>;
}
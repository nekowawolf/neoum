"use client";

import { useRef, useState, type FormEvent } from "react";
import { FiCheck, FiCpu, FiPlus, FiStar, FiTrash2, FiX } from "react-icons/fi";
import { VscEdit } from "react-icons/vsc";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import Dialog from "@/components/ui/dialog";
import { aiApi, type AIProvider } from "@/lib/ai-api";

interface Props {
  demo?: boolean;
  providers: AIProvider[];
  loading: boolean;
  error: string;
  onAdd: (provider: { name: string; baseUrl: string; apiKey: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onToggle: (id: string, update: { active?: boolean; name?: string; baseUrl?: string; apiKey?: string }) => Promise<void>;
  onDefault: (id: string) => Promise<void>;
}

const inputClass = "block mt-2 min-h-11 w-full min-w-0 rounded-xl border border-solid border-divider bg-background px-3 text-sm text-primary placeholder:text-muted";
const actionClass = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-4 py-2 text-sm enabled:hover:bg-hover disabled:opacity-40";

export default function AIProvidersSettings({ demo = false, providers, loading, error, onAdd, onDelete, onToggle, onDefault }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState("");
  const [formError, setFormError] = useState("");
  const [validation, setValidation] = useState<{ ok: boolean; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AIProvider | null>(null);
  const [editTarget, setEditTarget] = useState<AIProvider | null>(null);
  const [editName, setEditName] = useState("");
  const [editBaseUrl, setEditBaseUrl] = useState("");
  const [editApiKey, setEditApiKey] = useState("");
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const validationVersion = useRef(0);
  const atLimit = providers.length >= 6;

  function invalidate() {
    validationVersion.current += 1;
    setValidation(null);
    setFormError("");
  }

  function closeDelete() {
    if (busy) return;
    setDeleteTarget(null);
    requestAnimationFrame(() => deleteTrigger.current?.focus());
  }

  async function validateKey() {
    if (demo) { toast.info("Not available in the demo. Run Neoum locally to validate an API key."); return; }
    if (!baseUrl.trim() || !apiKey.trim()) return;
    const version = validationVersion.current;
    setTesting(true); setValidation(null);
    try {
      await aiApi.validateProvider({ name: name.trim() || "Provider", baseUrl: baseUrl.trim(), apiKey });
      if (version === validationVersion.current) setValidation({ ok: true, message: "API key verified." });
    } catch (cause) {
      if (version === validationVersion.current) setValidation({ ok: false, message: cause instanceof Error ? cause.message : "Could not verify this key." });
    } finally { setTesting(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (demo) { toast.info("Not available in the demo. Run Neoum locally to connect an AI provider."); return; }
    if (saving || testing || atLimit) return;
    setSaving(true); setFormError("");
    try {
      await onAdd({ name: name.trim(), baseUrl: baseUrl.trim(), apiKey });
      setName(""); setBaseUrl(""); setApiKey(""); setValidation(null); setShowForm(false);
      toast.success("AI provider connected.");
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not connect this provider.");
    } finally { setSaving(false); }
  }

  async function change(id: string, operation: () => Promise<void>) {
    if (busy) return;
    setBusy(id); setFormError("");
    try { await operation(); }
    catch (cause) { setFormError(cause instanceof Error ? cause.message : "Provider could not be updated."); }
    finally { setBusy(""); }
  }

  async function remove() {
    if (!deleteTarget || busy) return;
    setBusy(deleteTarget.id); setFormError("");
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
      toast.success("AI provider deleted.");
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Provider could not be deleted.");
    } finally { setBusy(""); }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTarget || busy || testing) return;
    setBusy(editTarget.id); setFormError("");
    try {
      await onToggle(editTarget.id, { name: editName.trim(), baseUrl: editBaseUrl.trim(), ...(editApiKey ? { apiKey: editApiKey } : {}) });
      setEditTarget(null); setEditApiKey("");
      toast.success("AI provider updated.");
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Provider could not be updated.");
    } finally { setBusy(""); }
  }

  const editForm = editTarget && <form onSubmit={(event) => void saveEdit(event)} className="space-y-4 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
    <div className="flex items-center justify-between"><h4 className="text-sm text-secondary">Edit provider</h4><button type="button" disabled={!!busy} onClick={() => setEditTarget(null)} aria-label="Close provider editor" className="inline-flex size-8 items-center justify-center rounded-full hover:bg-hover"><FiX aria-hidden="true" /></button></div>
    <label className="block text-xs text-secondary">Name<input required maxLength={80} value={editName} onChange={(event) => setEditName(event.target.value)} className={inputClass} /></label>
    <label className="block text-xs text-secondary">Base URL<input required type="url" maxLength={2048} value={editBaseUrl} onChange={(event) => setEditBaseUrl(event.target.value)} className={inputClass} /></label>
    <label className="block text-xs text-secondary">Replace API key (optional)<input type="password" autoComplete="new-password" maxLength={4096} value={editApiKey} onChange={(event) => setEditApiKey(event.target.value)} placeholder="Leave blank to keep the saved key" className={inputClass} /></label>
    <p className="text-xs leading-5 text-muted">The saved API key is never displayed. Changing the URL or key verifies the provider before saving.</p>
    {formError && <p role="alert" className="text-xs danger-text">{formError}</p>}
    <div className="flex justify-end"><button type="submit" disabled={!!busy || !editName.trim() || !editBaseUrl.trim()} className={actionClass}>{busy === editTarget.id ? "Saving…" : "Save changes"}</button></div>
  </form>;

  return <section aria-label="AI Providers" className="space-y-5">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm text-secondary">Providers</h3><span className="text-xs text-muted">{providers.length} / 6</span></div>
    <div className="grid grid-cols-2 gap-3 mobile:gap-2">
      <button type="button" disabled={atLimit || loading || !!editTarget} aria-expanded={showForm} aria-controls="provider-form" onClick={() => { setShowForm((current) => !current); setFormError(""); }} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-solid border-divider px-2 py-3 text-secondary enabled:hover:bg-hover disabled:opacity-40"><FiPlus className="text-xl" aria-hidden="true" /><span className="text-center text-[13px] mobile:text-xs">OpenAI-compatible</span></button>
      <button type="button" disabled className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-solid border-divider px-2 py-3 text-muted"><span className="text-center text-[13px] mobile:text-xs">Anthropic-compatible</span><span className="text-[10px]">Coming soon</span></button>
    </div>
    {atLimit && <p role="status" className="text-xs text-secondary">Provider limit reached. Remove one to add another.</p>}
    {showForm && !atLimit && <form id="provider-form" noValidate={demo} onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between"><h4 className="text-sm text-secondary">New provider</h4><button type="button" disabled={saving} onClick={() => { setShowForm(false); setApiKey(""); invalidate(); }} aria-label="Close provider form" className="inline-flex size-8 items-center justify-center rounded-full hover:bg-hover"><FiX aria-hidden="true" /></button></div>
      <label className="block text-xs text-secondary">Name<input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="My provider" className={inputClass} /></label>
      <label className="block text-xs text-secondary">Base URL<input required type="url" maxLength={2048} value={baseUrl} onChange={(event) => { setBaseUrl(event.target.value); invalidate(); }} placeholder="https://api.example.com/v1" className={inputClass} /></label>
      <div><label htmlFor="provider-api-key" className="block text-xs text-secondary">API Key</label><div className="mt-2 flex min-w-0 items-center gap-2"><input id="provider-api-key" required type="password" maxLength={4096} autoComplete="new-password" value={apiKey} onChange={(event) => { setApiKey(event.target.value); invalidate(); }} placeholder="Enter API key" aria-describedby={validation ? "provider-key-result" : undefined} className={`${inputClass} !mt-0 flex-1`} /><button type="button" disabled={testing || saving || (!demo && (!baseUrl.trim() || !apiKey.trim()))} aria-label="Validate API key" onClick={() => void validateKey()} className={`${actionClass} inline-flex shrink-0 items-center gap-1.5 !px-3 text-xs`}>{testing ? <NeoumLoading size={20} label="Validating API key" /> : <FiCheck aria-hidden="true" />}{testing ? "Checking…" : "Validate"}</button></div>
        {validation && <p id="provider-key-result" role={validation.ok ? "status" : "alert"} className={`mt-2 text-xs leading-5 ${validation.ok ? "text-green-600 dark:text-green-400" : "danger-text"}`}>{validation.message}</p>}
      </div>
      <p className="text-xs leading-5 text-muted">Connect any OpenAI-compatible API using its base URL and API key.</p>
      <div className="flex justify-end"><button type="submit" disabled={saving || testing || loading} className={`${actionClass} inline-flex items-center gap-2`}>{saving && <NeoumLoading size={20} label="Connecting provider" />}{saving ? "Connecting…" : "Connect"}</button></div>
    </form>}
    {editForm}
    {loading && providers.length === 0 && <p role="status" className="text-xs text-muted">Loading providers…</p>}
    {!loading && providers.length === 0 && <p className="py-3 text-center text-xs text-muted">No providers connected.</p>}
    <ul aria-label="Connected AI providers" className="grid grid-cols-2 gap-3 mobile:gap-2">{providers.map((provider) => <li key={provider.id} className="flex min-w-0 flex-col rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between gap-1"><FiCpu className="text-secondary" aria-hidden="true" /><div className="flex items-center gap-0.5"><button type="button" disabled={!!busy || !!editTarget || showForm} aria-label={`Edit ${provider.name}`} title="Edit provider" onClick={() => { setEditTarget(provider); setEditName(provider.name); setEditBaseUrl(provider.baseUrl); setEditApiKey(""); setFormError(""); }} className="inline-flex size-8 items-center justify-center rounded-full text-secondary hover:bg-hover disabled:opacity-40"><VscEdit aria-hidden="true" /></button><button type="button" disabled={!!busy || !provider.active || !!editTarget} aria-pressed={provider.isDefault} aria-label={`Set ${provider.name} as default provider`} title={provider.isDefault ? "Default provider" : "Set as default"} onClick={() => void change(provider.id, () => onDefault(provider.id))} className="inline-flex size-8 items-center justify-center rounded-full text-secondary hover:bg-hover disabled:opacity-40"><FiStar className={provider.isDefault ? "fill-current text-send" : ""} aria-hidden="true" /></button><button type="button" disabled={!!busy || !!editTarget} aria-label={`Delete ${provider.name}`} onClick={(event) => { deleteTrigger.current = event.currentTarget; setDeleteTarget(provider); setFormError(""); }} className="inline-flex size-8 items-center justify-center rounded-full text-secondary hover:bg-hover disabled:opacity-40"><FiTrash2 aria-hidden="true" /></button></div></div>
      <h4 className="mt-3 truncate text-sm font-medium" title={provider.name}>{provider.name}</h4><p className="mt-1 truncate text-[11px] text-muted" title={provider.baseUrl}>{provider.baseUrl}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-secondary">{provider.isDefault ? "Default · " : ""}{provider.active ? "Active" : "Inactive"}</span><button type="button" role="switch" aria-checked={provider.active} aria-label={`Activate ${provider.name}`} disabled={!!busy} onClick={() => void change(provider.id, () => onToggle(provider.id, { active: !provider.active }))} className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border border-solid border-divider transition-colors disabled:opacity-40 ${provider.active ? "bg-send" : "bg-hover"}`}><span className={`size-4 rounded-full bg-white shadow-sm transition-transform ${provider.active ? "translate-x-5" : "translate-x-1"}`} /></button></div>
    </li>)}</ul>
    {(formError || error) && <p role="alert" className="text-xs leading-5 danger-text">{formError || error}</p>}
    {deleteTarget && <Dialog open onClose={closeDelete} title="Delete AI provider" id="delete-ai-provider" role="alertdialog" describedBy="delete-ai-provider-description" className="inset-4 w-[420px] m-auto" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete AI provider</div>}>
      <div className="p-6 pt-3"><p id="delete-ai-provider-description" className="text-secondary text-sm leading-6">{deleteTarget.name} and its saved API key will be deleted. Your chats will remain.</p>{formError && <p role="alert" className="mt-3 text-xs danger-text">{formError}</p>}<div className="mt-7 flex justify-end gap-3"><button autoFocus type="button" disabled={!!busy} className={actionClass} onClick={closeDelete}>Cancel</button><button type="button" disabled={!!busy} className={`${actionClass} danger-action`} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete provider"}</button></div></div>
    </Dialog>}
  </section>;
}
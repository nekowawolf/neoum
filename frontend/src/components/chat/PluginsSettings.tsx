"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { FiGithub, FiInfo, FiLock, FiPlus, FiTrash2, FiUpload, FiX } from "react-icons/fi";
import { TbPuzzle } from "react-icons/tb";
import { toast } from "sonner";
import Dialog from "@/components/ui/dialog";
import NeoumLoading from "@/components/ui/neoumloading";
import { aiApi, isRealAIEnabled, type Plugin, type PluginImport, type SkillDiscovery } from "@/lib/ai-api";

const INPUT = "mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-solid border-divider bg-background px-3 text-sm text-primary placeholder:text-muted";
const ACTION = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-4 py-2 text-sm enabled:hover:bg-hover disabled:opacity-40";
const ICON = "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-secondary enabled:hover:bg-hover disabled:opacity-40";
const MAX_SKILL_BYTES = 2 * 1024 * 1024;
const DEMO_PLUGINS: Plugin[] = [{
  id: "humanizer", slug: "humanizer", name: "Humanizer",
  description: "Rewrite AI-sounding text without changing its meaning.", version: "4.0.0",
  sourceUrl: "https://github.com/blader/humanizer", sourceCommit: "a32f24407364c74c812b43c15926d638bee1e072",
  sizeBytes: 33628, active: true, builtIn: true, createdAt: "",
}];

export default function PluginsSettings({ demo = false }: { demo?: boolean }) {
  const enabled = isRealAIEnabled() && !demo;
  const [plugins, setPlugins] = useState<Plugin[]>(enabled ? [] : DEMO_PLUGINS);
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [discovery, setDiscovery] = useState<SkillDiscovery | null>(null);
  const [selectedPath, setSelectedPath] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Plugin | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [details, setDetails] = useState<Plugin | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialogTrigger = useRef<HTMLButtonElement | null>(null);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const formErrorRef = useRef<HTMLParagraphElement>(null);
  const atLimit = plugins.length >= 6;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void aiApi.listPlugins(AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]))
      .then(items => { if (!controller.signal.aborted) { setPlugins(items); setLoadError(""); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Plugins could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled]);

  useEffect(() => {
    if (formOpen && formError) formErrorRef.current?.scrollIntoView({ block: "nearest" });
  }, [formOpen, formError]);

  function canManagePlugins() {
    if (!enabled) toast.info("Not available in the demo. Run Neoum locally to manage plugins.");
    return enabled;
  }

  function closeForm() {
    if (busy) return;
    setFormOpen(false); setUrl(""); setError(""); setFormError(""); setDiscovery(null); setSelectedPath("");
    requestAnimationFrame(() => addTrigger.current?.focus());
  }

  async function install(input: PluginImport) {
    if (!canManagePlugins() || busy || atLimit) return;
    setBusy("install"); setError(""); setFormError("");
    try {
      const item = await aiApi.installPlugin(input);
      setPlugins(current => [...current, item]);
      setFormOpen(false); setUrl(""); setDiscovery(null); setSelectedPath("");
      toast.success("Plugin installed.");
      requestAnimationFrame(() => addTrigger.current?.focus());
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "This skill could not be installed.";
      if ("url" in input) setFormError(message);
      else setError(message);
    } finally { setBusy(""); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManagePlugins() || busy || atLimit) return;
    if (discovery) {
      const selected = discovery.skills.find(skill => skill.path === selectedPath);
      if (!selected || !selected.compatible || selected.installed) return;
      await install({ url: discovery.url, commit: discovery.commit, path: selected.path });
      return;
    }
    setBusy("discover"); setFormError(""); setError("");
    try {
      const result = await aiApi.discoverPlugins(url.trim());
      setDiscovery(result);
      const available = result.skills.filter(skill => skill.compatible && !skill.installed);
      setSelectedPath(available.length === 1 ? available[0].path : "");
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Skills could not be found.");
    } finally { setBusy(""); }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canManagePlugins() || busy || atLimit) return;
    setError("");
    if (file.name !== "SKILL.md") { setError("Choose a file named SKILL.md. Archives and executable plugins are not supported."); return; }
    if (file.size > MAX_SKILL_BYTES) { setError("Skills must be 2 MB or smaller."); return; }
    try {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      await install({ filename: file.name, content });
    } catch {
      setError("The file could not be read. Choose a UTF-8 SKILL.md file.");
    }
  }

  async function toggle(plugin: Plugin) {
    if (!canManagePlugins() || busy) return;
    setBusy(plugin.id); setError("");
    try {
      const item = await aiApi.togglePlugin(plugin.id, !plugin.active);
      setPlugins(current => current.map(entry => entry.id === item.id ? item : entry));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Plugin could not be updated.");
    } finally { setBusy(""); }
  }

  async function retry() {
    if (!canManagePlugins() || busy) return;
    setBusy("reload");
    try { setPlugins(await aiApi.listPlugins()); setLoadError(""); }
    catch (cause) { setLoadError(cause instanceof Error ? cause.message : "Plugins could not be loaded."); }
    finally { setBusy(""); }
  }

  function closeDialog() {
    if (busy) return;
    setDeleteTarget(null); setDeleteError(""); setDetails(null);
    requestAnimationFrame(() => dialogTrigger.current?.focus());
  }

  async function remove() {
    if (!canManagePlugins() || !deleteTarget || busy) return;
    setBusy(deleteTarget.id); setDeleteError("");
    try {
      await aiApi.deletePlugin(deleteTarget.id);
      setPlugins(current => current.filter(item => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success("Plugin uninstalled.");
      requestAnimationFrame(() => addTrigger.current?.focus());
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Plugin could not be uninstalled.");
    } finally { setBusy(""); }
  }

  return <section aria-label="Plugins" className="space-y-5">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm text-secondary">Skills</h3><span className="text-xs text-muted">{loading || loadError ? "—" : plugins.length} / 6</span></div>
    <div className="grid grid-cols-2 gap-3 mobile:gap-2">
      <button ref={addTrigger} type="button" disabled={atLimit || loading || !!busy || !!loadError} aria-expanded={formOpen} aria-controls="plugin-form" onClick={() => { if (!canManagePlugins()) return; setFormOpen(current => !current); setError(""); setFormError(""); }} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-solid border-divider px-2 py-3 text-secondary enabled:hover:bg-hover disabled:opacity-40"><FiGithub aria-hidden="true" className="text-xl" /><span className="text-center text-[13px] mobile:text-xs">GitHub</span></button>
      <button type="button" disabled={atLimit || loading || !!busy || !!loadError} onClick={() => { if (canManagePlugins()) fileInput.current?.click(); }} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-solid border-divider px-2 py-3 text-secondary enabled:hover:bg-hover disabled:opacity-40"><FiUpload aria-hidden="true" className="text-xl" /><span className="text-center text-[13px] mobile:text-xs">SKILL.md</span></button>
    </div>
    <input ref={fileInput} type="file" accept=".md,text/markdown" aria-label="Upload SKILL.md" className="hidden" onChange={event => void upload(event)} />
    {atLimit && <p role="status" className="text-xs text-secondary">Plugin limit reached. Uninstall one to add another.</p>}
    {formOpen && !atLimit && <form id="plugin-form" onSubmit={event => void submit(event)} className="space-y-4 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between gap-3"><h4 className="text-sm text-secondary">New skill</h4><button type="button" disabled={!!busy} onClick={closeForm} aria-label="Close skill form" className={ICON}><FiX aria-hidden="true" /></button></div>
      <label className="block text-xs text-secondary">GitHub URL<input autoFocus required type="url" maxLength={2048} disabled={!!busy} value={url} aria-invalid={!!formError} aria-describedby={formError ? "plugin-form-help plugin-form-error" : "plugin-form-help"} onChange={event => { setUrl(event.target.value); setFormError(""); setDiscovery(null); setSelectedPath(""); }} placeholder="https://github.com/owner/skills" className={INPUT} /></label>
      <div className="space-y-2"><p id="plugin-form-help" className="text-xs leading-5 text-muted">Text skills and reference files. Up to 2 MB per skill. No code execution.</p>{formError && <p ref={formErrorRef} id="plugin-form-error" role="alert" className="break-words text-xs leading-5 danger-text">{formError}</p>}</div>
      {discovery && <fieldset disabled={!!busy} className="min-w-0 space-y-2"><legend className="mb-2 text-xs text-secondary">Choose a skill</legend><div className="max-h-64 space-y-2 overflow-y-auto overscroll-contain p-0.5">{discovery.skills.map(skill => <label key={skill.path} className={`flex min-w-0 items-start gap-3 rounded-xl border border-solid border-divider p-3 ${skill.compatible && !skill.installed ? "cursor-pointer hover:bg-hover" : "cursor-not-allowed"}`}>
        <input type="radio" name="discovered-skill" value={skill.path} checked={selectedPath === skill.path} disabled={!skill.compatible || skill.installed || !!busy} onChange={() => { setSelectedPath(skill.path); setFormError(""); }} className="mt-0.5 shrink-0 accent-send" />
        <span className="min-w-0 flex-1"><span className="block break-words text-sm">{skill.name}<span className="ml-2 text-[10px] text-muted">{skill.installed ? "Installed" : skill.compatible ? `${skill.fileCount} text ${skill.fileCount === 1 ? "file" : "files"}` : "Unsupported"}</span></span>{skill.description && <span className="mt-1 line-clamp-2 block text-xs leading-5 text-muted">{skill.description}</span>}<span className="mt-1 block break-all text-[10px] leading-4 text-muted">{skill.path}</span>{!skill.compatible && <span className="mt-1 block break-words text-xs leading-5 text-secondary">{skill.reason}</span>}</span>
      </label>)}</div></fieldset>}
      <div className="flex justify-end"><button type="submit" disabled={!!busy || (!!discovery && !selectedPath)} className={`${ACTION} inline-flex items-center gap-2`}>{busy === "install" || busy === "discover" ? <NeoumLoading size={18} label={busy === "discover" ? "Finding skills" : "Installing skill"} /> : <FiPlus aria-hidden="true" />}{busy === "discover" ? "Finding…" : busy === "install" ? "Installing…" : discovery ? "Install" : "Find skills"}</button></div>
    </form>}
    {busy === "install" && !formOpen && <p role="status" className="flex items-center gap-2 text-xs text-muted"><NeoumLoading size={18} label="Installing skill" />Installing skill…</p>}
    {loading && <p role="status" className="text-xs text-muted">Loading plugins…</p>}
    <ul aria-label="Installed plugins" className="grid grid-cols-2 gap-3 mobile:gap-2">{plugins.map(plugin => <li key={plugin.id} className="flex min-w-0 flex-col rounded-2xl border border-solid border-divider p-4 mobile:p-3">
      <div className="flex items-center justify-between gap-1"><TbPuzzle aria-hidden="true" className="shrink-0 text-lg text-secondary" /><div className="flex items-center gap-0.5">
        <button type="button" disabled={!!busy} aria-label={`About ${plugin.name}`} title="Skill details" aria-haspopup="dialog" className={ICON} onClick={event => { dialogTrigger.current = event.currentTarget; setDetails(plugin); }}><FiInfo aria-hidden="true" /></button>
        {plugin.builtIn ? <span className="inline-flex size-8 shrink-0 items-center justify-center text-muted" title="Built-in skill" aria-label="Built-in skill; cannot be uninstalled"><FiLock aria-hidden="true" /></span> : <button type="button" disabled={!!busy} aria-label={`Uninstall ${plugin.name}`} title="Uninstall skill" aria-haspopup="dialog" className={ICON} onClick={event => { if (!canManagePlugins()) return; dialogTrigger.current = event.currentTarget; setDeleteTarget(plugin); setDeleteError(""); }}><FiTrash2 aria-hidden="true" /></button>}
      </div></div>
      <h4 className="mt-3 truncate text-sm font-medium" title={plugin.name}>{plugin.name}</h4>
      <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-muted" title={plugin.description}>{plugin.description}</p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-4"><span className="text-[11px] text-secondary">{plugin.active ? "Active" : "Inactive"}</span><button type="button" role="switch" aria-checked={plugin.active} aria-label={`Activate ${plugin.name}`} disabled={!!busy} onClick={() => void toggle(plugin)} className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border border-solid border-divider transition-colors disabled:opacity-40 ${plugin.active ? "bg-send" : "bg-hover"}`}><span className={`size-4 rounded-full bg-white shadow-sm transition-transform ${plugin.active ? "translate-x-5" : "translate-x-1"}`} /></button></div>
    </li>)}</ul>
    <p className="text-xs leading-5 text-muted">Active skills apply to new replies. Only install skills you trust.</p>
    {error && <p role="alert" className="text-xs leading-5 danger-text">{error}</p>}
    {loadError && <div className="space-y-2"><p role="alert" className="text-xs leading-5 danger-text">{loadError}</p><button type="button" disabled={!!busy} onClick={() => void retry()} className={ACTION}>Retry</button></div>}
    {details && <Dialog open onClose={closeDialog} title={details.name} id="plugin-details" className="inset-4 m-auto w-[420px]">
      <div className="space-y-4 p-5"><p className="text-sm leading-6 text-secondary">{details.description}</p><dl className="space-y-3 text-xs"><div className="flex justify-between gap-4"><dt className="text-muted">Type</dt><dd>Text skill{details.builtIn ? " · Built-in" : ""}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted">Version</dt><dd className="break-all text-right">{details.version || "Not specified"}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted">Size</dt><dd>{(details.sizeBytes / 1024).toFixed(1)} KB</dd></div><div className="flex justify-between gap-4"><dt className="text-muted">Source</dt><dd>{details.sourceUrl ? <a href={details.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">GitHub<span className="sr-only"> (opens in a new tab)</span></a> : "Uploaded file"}</dd></div></dl>{details.builtIn && <p className="text-xs leading-5 text-muted">Included with Neoum. Deactivate it at any time.</p>}</div>
    </Dialog>}
    {deleteTarget && <Dialog open onClose={closeDialog} title="Uninstall plugin" id="plugin-delete" role="alertdialog" describedBy="plugin-delete-description" className="inset-4 m-auto w-[420px]" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Uninstall plugin</div>}>
      <div className="p-6 pt-3"><p id="plugin-delete-description" className="text-sm leading-6 text-secondary">Uninstall <span className="break-words font-medium">{deleteTarget.name}</span>? Your chats will remain.</p>{deleteError && <p role="alert" className="mt-3 text-xs leading-5 danger-text">{deleteError}</p>}<div className="mt-7 flex justify-end gap-3"><button autoFocus type="button" disabled={!!busy} onClick={closeDialog} className={ACTION}>Cancel</button><button type="button" disabled={!!busy} onClick={() => void remove()} className={`${ACTION} danger-action`}>{busy ? "Uninstalling…" : "Uninstall"}</button></div></div>
    </Dialog>}
  </section>;
}
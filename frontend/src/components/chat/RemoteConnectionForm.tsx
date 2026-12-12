"use client";

import { useRef, useState, type FormEvent } from "react";
import { FiCheck, FiChevronDown, FiShield, FiX } from "react-icons/fi";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import Dropdown from "@/components/ui/dropdown";
import { aiApi, type RemoteConnection, type RemoteInput, type SSHAuthMethod } from "@/lib/ai-api";

interface Props {
  demo: boolean;
  connection?: RemoteConnection;
  onSave: (input: RemoteInput, id?: string) => Promise<void>;
  onClose: () => void;
}

const inputClass = "mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-solid border-divider bg-background px-3 text-sm text-primary placeholder:text-muted";
const actionClass = "chat-action-button min-h-10 rounded-full border border-solid border-divider px-4 py-2 text-sm enabled:hover:bg-hover disabled:opacity-40";
const methods: { id: SSHAuthMethod; label: string; description: string }[] = [
  { id: "password", label: "Password", description: "Use your SSH account password. Interactive MFA is not supported." },
  { id: "key", label: "Private key", description: "Use the private key matching the public key registered on your server." },
  { id: "agent", label: "Backend keys / SSH agent", description: "Use SSH keys from the backend machine, not your browser." },
  { id: "none", label: "Username token / no credentials", description: "Enter the service token as your username. No key or password required." },
];

export default function RemoteConnectionForm({ demo, connection, onSave, onClose }: Props) {
  const [name, setName] = useState(connection?.name ?? "");
  const [host, setHost] = useState(connection?.host ?? "");
  const [port, setPort] = useState(String(connection?.port ?? 22));
  const [username, setUsername] = useState(connection?.username ?? "");
  const [authMethod, setAuthMethod] = useState<SSHAuthMethod>(connection?.authMethod ?? "password");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [password, setPassword] = useState("");
  const [active, setActive] = useState(connection?.active ?? true);
  const [identity, setIdentity] = useState<{ hostKey: string; fingerprint: string } | null>(connection ? { hostKey: connection.hostKey, fingerprint: connection.fingerprint } : null);
  const [trusted, setTrusted] = useState(!!connection);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const method = methods.find((item) => item.id === authMethod)!;
  const retainCredentials = connection?.authMethod === authMethod;

  function invalidateHost() {
    version.current += 1; setIdentity(null); setTrusted(false); setError("");
  }

  async function inspect() {
    if (demo) { toast.info("Not available in the demo. Run Neoum locally to check an SSH server's host key."); return; }
    if (checking || saving) return;
    const current = ++version.current;
    setChecking(true); setError(""); setTrusted(false);
    try {
      const result = await aiApi.inspectRemoteHost(host.trim(), Number(port));
      if (current === version.current) setIdentity(result);
    } catch (cause) {
      if (current === version.current) setError(cause instanceof Error ? cause.message : "Could not inspect this server.");
    } finally { setChecking(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (demo) { toast.info("Not available in the demo. Run Neoum locally to connect an SSH server."); return; }
    if (saving || checking || !identity || !trusted) return;
    setSaving(true); setError("");
    try {
      await onSave({ name: name.trim(), host: host.trim(), port: Number(port), username: username.trim(), authMethod, privateKey, passphrase, password, hostKey: identity.hostKey, active }, connection?.id);
      toast.success(connection ? "Remote connection updated." : "SSH server connected.");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to this server.");
    } finally { setSaving(false); }
  }

  return <form id="remote-connection-form" noValidate={demo} onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-solid border-divider p-4 mobile:p-3">
    <div className="flex items-center justify-between gap-3"><h4 className="text-sm text-secondary">{connection ? "Edit connection" : "New SSH connection"}</h4><button type="button" disabled={saving} onClick={onClose} aria-label="Close connection form" className="inline-flex size-8 items-center justify-center rounded-full hover:bg-hover disabled:opacity-40"><FiX aria-hidden="true" /></button></div>
    <fieldset disabled={saving} className="min-w-0 space-y-4">
      <label className="block text-xs text-secondary">Name<input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="My development VM" className={inputClass} /></label>
      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3"><label className="block text-xs text-secondary">Host / IP address<input required maxLength={253} value={host} onChange={(event) => { setHost(event.target.value); invalidateHost(); }} placeholder="ssh.example.com or 192.0.2.10" autoCapitalize="none" spellCheck={false} className={inputClass} /></label><label className="block text-xs text-secondary">Port<input required type="number" min={1} max={65535} value={port} onChange={(event) => { setPort(event.target.value); invalidateHost(); }} className={inputClass} /></label></div>
      <label className="block text-xs text-secondary">Username / token<input required type={authMethod === "none" ? "password" : "text"} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={256} value={username} onChange={(event) => setUsername(event.target.value)} placeholder={authMethod === "none" ? "Username token from your VM service" : "ubuntu"} className={inputClass} /></label>
      <div><p className="text-xs text-secondary">Authentication</p><Dropdown label="Choose SSH authentication" align="left" className="mt-2" panelClassName="w-[min(300px,calc(100vw-64px))]" trigger={() => <span className="inline-flex min-h-10 items-center gap-3 rounded-full border border-solid border-divider px-4 text-sm">{method.label}<FiChevronDown aria-hidden="true" /></span>}>
        {(close) => <>{methods.map((item) => <button key={item.id} type="button" aria-pressed={authMethod === item.id} className="dropdown-option flex min-h-11 w-full items-center justify-between gap-3 rounded-[13px] p-3 text-left text-sm text-primary enabled:hover:bg-hover aria-pressed:bg-stack-chip" onClick={() => { setAuthMethod(item.id); setPrivateKey(""); setPassphrase(""); setPassword(""); close(); }}>{item.label}{authMethod === item.id && <FiCheck aria-hidden="true" />}</button>)}</>}
      </Dropdown><p className="mt-2 text-xs leading-5 text-muted">{method.description}</p></div>
      {authMethod === "key" && <><label className="block text-xs text-secondary">Private key<textarea required={!retainCredentials} rows={5} maxLength={32768} autoComplete="off" spellCheck={false} value={privateKey} onChange={(event) => setPrivateKey(event.target.value)} placeholder={retainCredentials ? "Leave blank to keep the saved private key" : "-----BEGIN OPENSSH PRIVATE KEY-----"} className={`${inputClass} resize-y py-3 font-mono text-xs`} /></label><label className="block text-xs text-secondary">Key passphrase (optional)<input type="password" autoComplete="new-password" maxLength={4096} value={passphrase} onChange={(event) => setPassphrase(event.target.value)} placeholder={retainCredentials ? "Leave blank to keep the saved passphrase" : "For encrypted private keys"} className={inputClass} /></label></>}
      {authMethod === "password" && <label className="block text-xs text-secondary">Password<input required={!retainCredentials} type="password" autoComplete="new-password" maxLength={4096} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={retainCredentials ? "Leave blank to keep the saved password" : "Server password"} className={inputClass} /></label>}
      <div className="space-y-3 rounded-xl border border-solid border-divider p-3"><div className="flex flex-wrap items-center justify-between gap-3"><span className="inline-flex items-center gap-2 text-xs text-secondary"><FiShield aria-hidden="true" />Server identity</span><button type="button" disabled={checking || (!demo && (!host.trim() || !Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535))} onClick={() => void inspect()} className={`${actionClass} inline-flex items-center gap-2 !text-xs`}>{checking && <NeoumLoading size={20} label="Checking server identity" />}{checking ? "Checking…" : identity ? "Recheck host key" : "Get host key"}</button></div>
        {identity && <><p className="break-all font-mono text-[11px] leading-5 text-secondary">{identity.fingerprint}</p><label className="flex items-start gap-2 text-xs leading-5 text-secondary"><input type="checkbox" checked={trusted} onChange={(event) => setTrusted(event.target.checked)} className="mt-1 accent-[var(--text-primary)]" /><span>I verified this fingerprint with my provider and trust this server.</span></label></>}
        {!identity && <p className="text-xs leading-5 text-muted">Verify the fingerprint with your server provider before trusting it.</p>}
      </div>
      <label className="flex items-start gap-2 text-xs leading-5 text-secondary"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="mt-1 accent-[var(--text-primary)]" /><span>Allow AI commands with this SSH user&apos;s permissions.</span></label>
    </fieldset>
    <p className="text-xs leading-5 text-muted">Credentials are encrypted and never sent to the AI model.</p>
    {error && <p role="alert" className="text-xs leading-5 danger-text">{error}</p>}
    <div className="flex justify-end"><button type="submit" disabled={saving || checking || (!demo && (!trusted || !identity))} className={`${actionClass} inline-flex items-center gap-2`}>{saving && <NeoumLoading size={20} label="Verifying SSH connection" />}{saving ? "Verifying…" : connection ? "Save connection" : "Connect"}</button></div>
  </form>;
}
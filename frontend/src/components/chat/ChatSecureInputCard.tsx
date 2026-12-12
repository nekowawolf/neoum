"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FiLock } from "react-icons/fi";
import { aiApi } from "@/lib/ai-api";
import type { ChatSecureInput } from "@/types/chat";

const INPUT = "mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-solid border-divider bg-background px-3 text-sm text-primary placeholder:text-muted";
const ACTION = "inline-flex min-h-9 items-center justify-center rounded-full border border-solid border-divider px-3 py-2 text-xs enabled:hover:bg-hover disabled:opacity-40";

export default function ChatSecureInputCard({ request }: { request: ChatSecureInput }) {
  const [resolved, setResolved] = useState<ChatSecureInput | null>(null);
  const [secret, setSecret] = useState("");
  const [username, setUsername] = useState(request.username);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = request.status !== "pending" ? request : resolved ?? request;
  const pending = current.status === "pending";

  useEffect(() => {
    if (!pending) return;
    let active = true;
    let inFlight = false;
    async function sync() {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await aiApi.getSecureInput(request.id);
        if (active && result.status !== "pending") { setResolved(result); setSecret(""); }
      } catch { /* Keep private input retryable during temporary network errors. */ }
      finally { inFlight = false; }
    }
    void sync();
    const timer = window.setInterval(() => void sync(), 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [pending, request.id]);

  async function submit(event?: FormEvent<HTMLFormElement>, cancel = false) {
    event?.preventDefault();
    if (!pending || saving) return;
    setSaving(true); setError("");
    try {
      setResolved(await aiApi.answerSecureInput(request.id, cancel ? { cancel: true } : { secret, username }));
      setSecret("");
      window.dispatchEvent(new Event("neoum:secure-store-updated"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Private input could not be saved.");
    } finally { setSaving(false); }
  }

  if (!pending) return <p role="status" className="my-3 flex items-center gap-2 text-xs text-muted"><FiLock aria-hidden="true" />{current.status === "saved" ? "Private input saved." : current.status === "expired" ? "Private input expired." : "Private input cancelled."}</p>;

  return <form aria-label="Private secret input" onSubmit={event => void submit(event)} className="my-3 min-w-0 space-y-3 rounded-2xl border border-solid border-divider bg-card-muted p-4 mobile:p-3">
    <div className="flex items-center gap-2.5"><FiLock aria-hidden="true" className="shrink-0 text-secondary" /><h3 className="min-w-0 truncate text-sm font-medium">{request.name}</h3></div>
    <p className="break-all text-xs leading-5 text-secondary">Allow {request.mode === "bearer" ? "API access" : "login"} to <span className="font-medium">{request.host}</span></p>
    <fieldset disabled={saving} className="min-w-0 space-y-3">
      {request.mode !== "bearer" && <label className="block text-xs text-secondary">Username or email<input required maxLength={1024} autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} className={INPUT} /></label>}
      {request.needsSecret && <label className="block text-xs text-secondary">{request.mode === "bearer" ? "API key or token" : "Password"}<input autoFocus required type="password" maxLength={8192} autoComplete="new-password" value={secret} onChange={event => setSecret(event.target.value)} className={INPUT} /></label>}
    </fieldset>
    <p className="text-xs leading-5 text-muted">{request.needsSecret ? "Saved to Secure Store. Never sent to the AI." : "Use the saved secret for this website. AI never sees its value."}</p>
    {error && <p role="alert" className="text-xs leading-5 danger-text">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => void submit(undefined, true)} className={ACTION}>Cancel</button><button type="submit" disabled={saving} className={ACTION}>{saving ? "Saving…" : request.needsSecret ? "Save & continue" : "Allow & continue"}</button></div>
  </form>;
}
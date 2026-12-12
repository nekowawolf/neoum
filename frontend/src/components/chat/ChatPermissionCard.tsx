"use client";

import { useEffect, useId, useState } from "react";
import { FiCheck, FiChevronRight, FiClock, FiShield, FiX } from "react-icons/fi";
import { aiApi } from "@/lib/ai-api";
import type { ChatPermission } from "@/types/chat";

export default function ChatPermissionCard({ permission }: { permission: ChatPermission }) {
  const [resolved, setResolved] = useState<ChatPermission | null>(null);
  const [remaining, setRemaining] = useState(600);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const current = permission.status !== "pending" ? permission : resolved ?? permission;
  const pending = current.status === "pending";

  useEffect(() => {
    if (!pending) return;
    let active = true;
    let inFlight = false;
    const sync = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await aiApi.getPermission(permission.id);
        if (active && result.status !== "pending") setResolved(result);
      } catch { /* The SSE result remains authoritative during temporary network errors. */ }
      finally { inFlight = false; }
    };
    const tick = () => setRemaining(Math.max(0, Math.ceil((permission.expiresAt - Date.now()) / 1000)));
    tick();
    void sync();
    const clock = window.setInterval(tick, 1000);
    const poll = window.setInterval(() => void sync(), 3000);
    return () => { active = false; window.clearInterval(clock); window.clearInterval(poll); };
  }, [pending, permission.id, permission.expiresAt]);

  async function decide(decision: "approved" | "rejected") {
    if (!pending || saving || remaining <= 0) return;
    setSaving(true);
    setError("");
    try {
      setResolved(await aiApi.decidePermission(permission.id, decision));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your decision could not be saved.");
      try { setResolved(await aiApi.getPermission(permission.id)); } catch { /* Allow retry if the network recovers. */ }
    } finally { setSaving(false); }
  }

  // Keep the approval record for history, but hide the card as soon as the
  // backend confirms approval (POST, polling, SSE or restored conversation).
  if (current.status === "approved") return null;

  const title = pending ? "Approval required" : current.status === "expired" ? "Approval expired" : current.status === "cancelled" ? "Action cancelled" : "Action rejected";
  return <section aria-label="Action approval" className="my-3 min-w-0 rounded-xl border border-solid border-divider bg-card-muted p-3">
    <div className="flex min-h-10 items-center gap-2.5">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-stack-chip text-secondary"><FiShield aria-hidden="true" className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <button type="button" aria-label="Action approval details" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded(value => !value)} className="-ml-1.5 inline-flex min-h-7 max-w-full items-center gap-1 rounded-md px-1.5 text-left text-sm font-medium transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send motion-reduce:transition-none">
          <span className="truncate" role="status">{title}</span>
          <FiChevronRight aria-hidden="true" className={`size-3.5 shrink-0 text-muted transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`} />
        </button>
        <p className="truncate text-xs text-muted" title={permission.connectionName}>{permission.connectionName}</p>
      </div>
    </div>
    <div id={detailsId} hidden={!expanded} role="region" aria-label="Command details" className="mt-3 border-t border-solid border-divider pt-3">
      <p className="text-xs leading-5 text-secondary">{permission.reason}</p>
      <pre tabIndex={expanded ? 0 : -1} aria-label="Command" className="mt-2 max-h-40 min-w-0 max-w-full overflow-auto overscroll-contain whitespace-pre rounded-lg border border-solid border-divider bg-background p-2.5 text-xs leading-5"><code>{permission.command}</code></pre>
      {!pending && <p className="mt-2 text-xs leading-5 text-muted">{current.status === "expired" ? "No response within 10 minutes. Automatically rejected." : "This command was not run by this request."}</p>}
    </div>
    {pending ? <>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="flex items-center gap-1.5 text-xs text-muted"><FiClock aria-hidden="true" />{remaining > 0 ? `Auto-reject in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "Expired — waiting for confirmation"}</p>
        <div className="ml-auto flex gap-1.5">
          <button type="button" disabled={saving || remaining <= 0} onClick={() => void decide("rejected")} className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border border-solid border-divider px-2.5 text-xs leading-4 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send disabled:opacity-50 motion-reduce:transition-none"><FiX aria-hidden="true" className="size-3 shrink-0" />Reject</button>
          <button type="button" disabled={saving || remaining <= 0} onClick={() => void decide("approved")} className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border border-solid border-transparent bg-primary px-2.5 text-xs leading-4 text-background transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send disabled:opacity-50 motion-reduce:transition-none"><FiCheck aria-hidden="true" className="size-3 shrink-0" />Approve once</button>
        </div>
      </div>
    </> : null}
    {error && <p role="alert" className="mt-3 text-xs leading-5 text-secondary">{error}</p>}
  </section>;
}
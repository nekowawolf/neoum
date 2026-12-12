"use client";

import { useEffect, useState } from "react";
import { FiCheck, FiShield, FiUnlock } from "react-icons/fi";
import { toast } from "sonner";
import { aiApi, isRealAIEnabled } from "@/lib/ai-api";

const MODES = [
  { id: "ask", label: "Always ask", icon: FiShield, description: "Ask for approval before risky actions." },
  { id: "full_access", label: "Full access", icon: FiUnlock, description: "Act without approval, including destructive changes." },
] as const;

export default function PermissionSettings() {
  const enabled = isRealAIEnabled();
  const [mode, setMode] = useState<"ask" | "full_access" | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    aiApi.getPermissionSettings().then(result => { if (active) setMode(result.mode); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Permissions could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled]);

  async function update(next: "ask" | "full_access") {
    if (!enabled) { toast.info("Not available in the demo. Run Neoum locally to change access mode."); return; }
    if (saving || loading || !mode || next === mode) return;
    setSaving(true);
    setError("");
    try {
      const result = await aiApi.updatePermissionSettings(next);
      setMode(result.mode);
      toast.success("Permission settings updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Permissions could not be saved.");
    } finally { setSaving(false); }
  }

  return <section aria-label="Permission" className="space-y-5">
    <fieldset disabled={enabled && (loading || saving || !mode)}>
      <legend className="mb-4 text-sm text-secondary">Access mode</legend>
      <div className="space-y-3">
        {MODES.map(({ id, label, icon: Icon, description }) => <label key={id} className="relative block cursor-pointer">
          <input type="radio" className="peer sr-only" name="permission-mode" value={id} checked={mode === id} onChange={() => void update(id)} />
          <span className="flex items-start gap-3 rounded-2xl border border-solid border-divider p-4 transition-colors peer-checked:border-accent peer-checked:bg-stack-chip peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            <Icon aria-hidden="true" className="mt-0.5 shrink-0 text-lg text-secondary" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{label}</span><span className="mt-1.5 block text-xs leading-5 text-muted">{description}</span></span>
            {mode === id && <FiCheck aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />}
          </span>
        </label>)}
      </div>
    </fieldset>
    <p className="text-xs leading-5 text-muted">Unanswered requests are rejected after 10 minutes.</p>
    {loading && <p role="status" className="text-xs text-muted">Loading permissions…</p>}
    {error && <p role="alert" className="text-xs text-secondary">{error}</p>}
  </section>;
}
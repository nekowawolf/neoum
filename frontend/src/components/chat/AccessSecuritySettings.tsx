"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FiLogOut } from "react-icons/fi";
import { toast } from "sonner";
import NeoumLoading from "@/components/ui/neoumloading";
import { aiApi, isRealAIEnabled, type AccessSettings } from "@/lib/ai-api";

interface AccessSecuritySettingsProps {
  authEnabled: boolean;
  defaultPassword: boolean;
  onAutoLockDaysChange?: (days: 3 | 6 | 12) => void;
  onPasswordChanged?: () => void;
  onLogout?: () => void;
  loggingOut?: boolean;
}

const INPUT_CLASS = "mt-2 block min-h-11 w-full rounded-xl border border-solid border-divider bg-background px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
const ACTION_CLASS = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-solid border-divider px-4 py-2 text-sm enabled:hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50";
const LOCK_DURATIONS = [3, 6, 12] as const;

export default function AccessSecuritySettings({ authEnabled, defaultPassword, onAutoLockDaysChange, onPasswordChanged, onLogout, loggingOut = false }: AccessSecuritySettingsProps) {
  const backendEnabled = isRealAIEnabled();
  const [settings, setSettings] = useState<AccessSettings | null>(null);
  const [loading, setLoading] = useState(backendEnabled);
  const [error, setError] = useState("");
  const [savingDuration, setSavingDuration] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    if (!backendEnabled) return;
    let active = true;
    aiApi.getAccessSettings().then((result) => {
      if (active) setSettings(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Security settings could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [backendEnabled]);

  async function updateLockDuration(autoLockDays: 3 | 6 | 12) {
    if (!backendEnabled) { toast.info("Not available in the demo. Run Neoum locally to change auto-lock settings."); return; }
    if (savingDuration || !settings || autoLockDays === settings.autoLockDays) return;
    const previousDays = settings.autoLockDays;
    setSavingDuration(true);
    setError("");
    setSettings((current) => current ? { ...current, autoLockDays } : current);
    try {
      await aiApi.updateAutoLock(autoLockDays);
      onAutoLockDaysChange?.(autoLockDays);
      toast.success(`Auto-lock updated to ${autoLockDays} days.`);
    } catch (cause) {
      setSettings((current) => current ? { ...current, autoLockDays: previousDays } : current);
      setError(cause instanceof Error ? cause.message : "Auto-lock settings could not be saved.");
    } finally {
      setSavingDuration(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!backendEnabled) { toast.info("Not available in the demo. Run Neoum locally to change your password."); return; }
    if (savingPassword) return;
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 4) {
      setError("Your new password must contain at least 4 characters.");
      return;
    }
    setSavingPassword(true);
    setError("");
    try {
      await aiApi.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSettings((current) => current ? { ...current, passwordChanged: true } : current);
      onPasswordChanged?.();
      toast.success("Workspace password updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Workspace password could not be changed.");
    } finally {
      setSavingPassword(false);
    }
  }

  return <section aria-label="Access and security" className="space-y-5">
    <div>
      <h4 className="text-sm text-secondary">Auto-lock after</h4>
      <p className="mt-1.5 text-xs leading-5 text-muted">Lock after inactivity.</p>
      <fieldset disabled={backendEnabled && (loading || savingDuration || !settings)} className={`mt-4 grid grid-cols-3 gap-2.5 ${backendEnabled && (loading || !settings) ? "opacity-50" : ""}`}>
        <legend className="sr-only">Automatic lock duration</legend>
        {LOCK_DURATIONS.map((days) => <label key={days} className="relative cursor-pointer">
          <input type="radio" name="auto-lock-duration" value={days} checked={settings?.autoLockDays === days} onChange={() => void updateLockDuration(days)} className="peer sr-only" />
          <span className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-solid border-divider px-2 text-[13px] text-secondary transition-colors peer-checked:border-accent peer-checked:bg-stack-chip peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent mobile:text-xs">{days} days</span>
        </label>)}
      </fieldset>
      {backendEnabled && !authEnabled && <p className="mt-3 text-xs leading-5 text-muted">Sign-in and auto-lock are off in local mode.</p>}
      {loading && <p className="mt-3 text-xs text-muted">Loading security settings…</p>}
    </div>

    <form noValidate={!backendEnabled} onSubmit={(event) => void updatePassword(event)} className="space-y-4 border-t border-solid border-divider pt-5">
      <div>
        <h4 className="text-sm text-secondary">Change password</h4>
        {(!backendEnabled || (settings ? !settings.passwordChanged : !loading && defaultPassword)) && <p className="mt-2 text-xs leading-5 text-muted">The default password on first launch is <span className="font-medium text-secondary">1212</span>. Change it before hosting publicly.</p>}
      </div>
      <label className="block text-xs text-secondary">Current password<input required disabled={backendEnabled && (!settings || savingPassword)} type="password" autoComplete="current-password" minLength={1} maxLength={256} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Enter your current password" className={INPUT_CLASS} /></label>
      <label className="block text-xs text-secondary">New password<input required type="password" autoComplete="new-password" minLength={4} maxLength={256} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 4 characters" className={INPUT_CLASS} /></label>
      <label className="block text-xs text-secondary">Confirm new password<input required type="password" autoComplete="new-password" minLength={4} maxLength={256} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter your new password" className={INPUT_CLASS} /></label>
      <div className="flex justify-end"><button type="submit" disabled={backendEnabled && (!settings || loading || savingPassword || !currentPassword || !newPassword || !confirmPassword)} className={ACTION_CLASS}>{savingPassword && <NeoumLoading size={20} label="Updating password" />}{savingPassword ? "Updating…" : "Change password"}</button></div>
    </form>

    {error && <p role="alert" className="text-xs leading-5 text-red-500">{error}</p>}

    {authEnabled && onLogout && <div className="flex items-center justify-between gap-4 border-t border-solid border-divider pt-5">
      <div><h4 className="text-sm text-secondary">End your session</h4><p className="mt-1.5 text-xs leading-5 text-muted">Lock this device.</p></div>
      <button type="button" disabled={loggingOut} onClick={onLogout} className={`${ACTION_CLASS} shrink-0`}>{loggingOut && <NeoumLoading size={20} label="Signing out" />}<FiLogOut aria-hidden="true" />Sign out</button>
    </div>}
  </section>;
}
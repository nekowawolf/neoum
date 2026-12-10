"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Logo from "@/components/Logo";
import { FiLock } from "react-icons/fi";
import NeoumLoading from "@/components/ui/neoumloading";
import { toast } from "sonner";
import ChatWorkspace from "@/components/chat/ChatWorkspace";
import { aiApi, isRealAIEnabled, type AuthStatus } from "@/lib/ai-api";

export default function WorkspaceAccessGate() {
  const backendEnabled = isRealAIEnabled();
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  function updateAutoLockDays(autoLockDays: 3 | 6 | 12) {
    setStatus((current) => current ? { ...current, autoLockDays } : current);
  }

  function markPasswordChanged() {
    setStatus((current) => current ? { ...current, defaultPassword: false } : current);
  }

  useEffect(() => {
    if (!backendEnabled) return;
    let active = true;
    aiApi.getAuthStatus().then((result) => {
      if (active) setStatus(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not connect to the Neoum backend.");
    });
    return () => { active = false; };
  }, [backendEnabled]);

  const lockWorkspace = useCallback(() => {
    setStatus((current) => current ? { ...current, authenticated: false } : current);
  }, []);

  useEffect(() => {
    if (!status?.authenticated || !status.enabled) return;
    window.addEventListener("neoum:authentication-required", lockWorkspace);
    return () => window.removeEventListener("neoum:authentication-required", lockWorkspace);
  }, [lockWorkspace, status?.authenticated, status?.enabled]);

  useEffect(() => {
    if (!status?.authenticated || !status.enabled || !status.autoLockDays) return;
    let active = true;
    const checkSession = () => {
      aiApi.getAuthStatus().then((current) => {
        if (active) setStatus(current);
      }).catch(() => undefined);
    };
    const timer = window.setInterval(checkSession, 60_000);
    let lastActivityCheck = 0;
    const refreshTimer = () => {
      const currentTime = Date.now();
      if (document.visibilityState === "visible" && currentTime - lastActivityCheck >= 60_000) {
        lastActivityCheck = currentTime;
        aiApi.refreshSession().catch(() => undefined);
      }
    };
    const activityEvents = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    for (const eventName of activityEvents) window.addEventListener(eventName, refreshTimer, { passive: true });
    return () => {
      active = false;
      window.clearInterval(timer);
      for (const eventName of activityEvents) window.removeEventListener(eventName, refreshTimer);
    };
  }, [lockWorkspace, status?.authenticated, status?.autoLockDays, status?.enabled]);

  if (!backendEnabled) return <ChatWorkspace />;

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !password) return;
    setSubmitting(true);
    setError("");
    try {
      await aiApi.login(password);
      setPassword("");
      const nextStatus = await aiApi.getAuthStatus();
      setStatus(nextStatus);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await aiApi.logout();
      setStatus((current) => current ? { ...current, authenticated: false } : current);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not sign out. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  if (!status) return (
    <main className="flex min-h-dvh items-center justify-center px-6" aria-live="polite">
      {error ? <p role="alert" className="max-w-md text-center text-sm text-secondary">{error}</p> : <NeoumLoading label="Connecting to Neoum" />}
    </main>
  );

  if (status.enabled && !status.authenticated) return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-12">
      <section aria-labelledby="login-heading" className="w-full max-w-[380px]">
        <div className="mb-3 flex justify-start">
          <Logo className="size-10" />
        </div>
        <h1 id="login-heading" className="text-3xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-2 text-sm leading-6 text-secondary">Sign in to access your Neoum AI workspace</p>
        <div className="my-7 border-t border-solid border-divider" />
        <form onSubmit={(event) => void submitLogin(event)} className="space-y-5">
          <label htmlFor="workspace-password" className="block text-sm text-secondary">Password</label>
          <input id="workspace-password" autoFocus required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" aria-describedby={error ? "login-message" : undefined} className="-mt-3 block min-h-11 w-full rounded-xl border border-solid border-divider bg-transparent px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" />
          {error && <p id="login-message" role="alert" className="text-sm text-red-500">{error}</p>}
          <button type="submit" disabled={submitting || !password} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-send px-5 text-sm font-medium text-white transition-colors enabled:hover:bg-send-hover disabled:cursor-not-allowed disabled:opacity-55">
            {submitting ? <><NeoumLoading size={20} label="Signing in" />Signing in…</> : <><FiLock aria-hidden="true" />Sign in</>}
          </button>
        </form>
        {status.defaultPassword && (
          <p className="mt-5 text-center text-xs leading-5 text-muted">
            <span className="block">Default password: <span className="font-medium text-secondary">1212</span></span>
            <span className="block">Change it in Settings → Access &amp; Security.</span>
          </p>
        )}
      </section>
    </main>
  );

  return <ChatWorkspace authEnabled={status.enabled} defaultPassword={status.defaultPassword} onAutoLockDaysChange={updateAutoLockDays} onPasswordChanged={markPasswordChanged} onLogout={logout} loggingOut={loggingOut} />;
}
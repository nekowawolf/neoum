"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FaGithub } from "react-icons/fa";
import { FiAlertCircle, FiArrowUpRight } from "react-icons/fi";
import Logo from "@/components/Logo";
import { APP_VERSION, REPOSITORY_URL, type UpdateStatus } from "@/lib/app-version";

export default function AboutSettings() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const request = useRef<AbortController | null>(null);

  const checkForUpdates = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setError("");
    try {
      const response = await fetch("/api/updates", {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (!response.ok) throw new Error("Could not check for updates. Please try again later.");
      const result = await response.json() as UpdateStatus;
      if (!controller.signal.aborted) {
        setStatus(result);
        if (result.updateAvailable) setExpanded(true);
      }
    } catch {
      if (!controller.signal.aborted) setError("Could not check for updates. Check your connection or try again later.");
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return checkForUpdates();
    });
    return () => { active = false; request.current?.abort(); };
  }, [checkForUpdates]);

  function toggleUpdateStatus() {
    setExpanded(!expanded);
    if (!expanded && !checking) void checkForUpdates();
  }

  return <section aria-label="About Neoum" className="flex flex-col items-start gap-4 py-3">
    <Logo className="size-12" />
    <div>
      <h3 className="text-base font-medium">About Neoum</h3>
      <div className="mt-1 flex items-center gap-1 text-sm text-secondary">
        <p>Version <span className="font-medium text-primary">{APP_VERSION}</span></p>
        <button type="button" onClick={toggleUpdateStatus} aria-label="Check version updates" aria-expanded={expanded} aria-controls="about-update-status" title="Check for updates" className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${status?.updateAvailable ? "text-accent" : "text-muted"}`}><FiAlertCircle aria-hidden="true" className="size-3.5" /></button>
      </div>
      <div id="about-update-status" hidden={!expanded} role="status" aria-live="polite" aria-atomic="true" className="mt-1 text-xs leading-5 text-secondary">
        {expanded && (checking ? <p>Checking for updates…</p> : error ? <p>{error}</p> : status?.updateAvailable ? <p>
          Version {status.latestVersion} is available.{" "}
          <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent underline-offset-4 hover:underline" aria-label="View update on GitHub (opens in a new tab)">View on GitHub<FiArrowUpRight aria-hidden="true" /></a>
        </p> : status ? <p>You are up to date.</p> : null)}
      </div>
    </div>
    <p className="text-sm leading-6 text-secondary">Neoum is an open-source AI workspace that brings conversations, knowledge, and autonomous agents together. Connect your preferred AI models to research, create, and automate everyday work in a flexible, local-first environment.</p>

    <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-solid border-divider px-5 py-2 text-[14px] hover:bg-hover" aria-label="View Neoum on GitHub (opens in a new tab)"><FaGithub aria-hidden="true" className="text-base" />View on GitHub</a>
  </section>;
}
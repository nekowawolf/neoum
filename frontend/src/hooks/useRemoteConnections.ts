"use client";

import { useCallback, useEffect, useState } from "react";
import { aiApi, isRealAIEnabled, type RemoteConnection, type RemoteInput } from "@/lib/ai-api";

export function useRemoteConnections() {
  const enabled = isRealAIEnabled();
  const [connections, setConnections] = useState<RemoteConnection[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void aiApi.listRemotes(AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])).then((items) => {
      if (!controller.signal.aborted) { setConnections(items); setError(""); }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load remote connections.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled]);

  const refresh = useCallback(async () => {
    const items = await aiApi.listRemotes();
    setConnections(items); setError("");
  }, []);

  const save = useCallback(async (input: RemoteInput, id?: string) => {
    const item = id ? await aiApi.editRemote(id, input) : await aiApi.addRemote(input);
    setConnections((current) => [...current.filter((remote) => remote.id !== item.id), item].sort((a, b) => a.name.localeCompare(b.name)));
    setError("");
  }, []);

  const toggle = useCallback(async (id: string, active: boolean) => {
    const item = await aiApi.toggleRemote(id, active);
    setConnections((current) => current.map((remote) => remote.id === id ? item : remote));
  }, []);

  const remove = useCallback(async (id: string) => {
    await aiApi.deleteRemote(id);
    setConnections((current) => current.filter((remote) => remote.id !== id));
  }, []);

  const test = useCallback(async (id: string) => {
    try { await aiApi.testRemote(id); }
    finally { await refresh(); }
  }, [refresh]);

  return { connections, loading, error, save, toggle, remove, test, refresh };
}
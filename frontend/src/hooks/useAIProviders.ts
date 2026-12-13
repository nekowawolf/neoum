"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { aiApi, isRealAIEnabled, type AIModel, type AIProvider } from "@/lib/ai-api";

export function useAIProviders() {
  const enabled = isRealAIEnabled();
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [models, setModels] = useState<AIModel[]>([]);
  const [defaultModelId, setDefaultModelId] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [providersLoading, setProvidersLoading] = useState(enabled);
  const [error, setError] = useState("");
  const catalogRequest = useRef<AbortController | null>(null);
  const providerVersion = useRef(0);

  const refreshModels = useCallback(async () => {
    if (!enabled) return;
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setError("");
    setLoading(true);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const nextModels = await aiApi.listModels(signal);
      if (controller.signal.aborted) return;
      setModels(nextModels.models);
      setDefaultModelId(nextModels.defaultModelId);
      setError(nextModels.errors.map((item) => item.message).join(" "));
      return nextModels;
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "Could not load AI models.");
      throw cause;
    } finally {
      if (catalogRequest.current === controller) setLoading(false);
    }
  }, [enabled]);

  const refreshProviderList = useCallback(async () => {
    const version = ++providerVersion.current;
    try {
      const nextProviders = await aiApi.listProviders();
      if (version === providerVersion.current) setProviders(nextProviders);
    } finally {
      if (version === providerVersion.current) setProvidersLoading(false);
    }
  }, []);

  const refreshProviders = useCallback(async () => {
    const [, catalog] = await Promise.all([refreshProviderList(), refreshModels()]);
    return catalog;
  }, [refreshProviderList, refreshModels]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void Promise.resolve().then(() => {
      if (alive) return refreshProviders();
    }).catch((cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : "Could not connect to the Neoum backend.");
    });
    return () => { alive = false; providerVersion.current += 1; catalogRequest.current?.abort(); };
  }, [enabled, refreshProviders]);

  const reconcileProviders = useCallback(async () => {
    catalogRequest.current?.abort();
    await refreshProviderList();
    // Provider controls must not wait for remote model discovery.
    void refreshModels().catch(() => {});
  }, [refreshProviderList, refreshModels]);

  const addProvider = useCallback(async (input: { name: string; baseUrl: string; apiKey: string }) => {
    const provider = await aiApi.addProvider(input);
    setProviders((current) => [...current.filter((item) => item.id !== provider.id), provider]);
    await reconcileProviders();
    return provider;
  }, [reconcileProviders]);

  const deleteProvider = useCallback(async (id: string) => {
    await aiApi.deleteProvider(id);
    setProviders((current) => current.filter((provider) => provider.id !== id));
    setModels((current) => current.filter((model) => model.providerId !== id));
    setDefaultModelId((current) => current?.startsWith(`${id}:`) ? null : current);
    await reconcileProviders();
  }, [reconcileProviders]);

  const setDefault = useCallback(async (modelId: string) => {
    await aiApi.setDefaultModel(modelId);
    catalogRequest.current?.abort();
    setLoading(false);
    setDefaultModelId(modelId);
  }, []);

  const updateProvider = useCallback(async (id: string, update: { active?: boolean; name?: string; baseUrl?: string; apiKey?: string }) => {
    const updated = await aiApi.updateProvider(id, update);
    setProviders((current) => current.map((provider) => provider.id === id ? updated : provider));
    if (update.active === false) {
      setModels((current) => current.filter((model) => model.providerId !== id));
      setDefaultModelId((current) => current?.startsWith(`${id}:`) ? null : current);
    }
    await reconcileProviders();
  }, [reconcileProviders]);
  const setDefaultProvider = useCallback(async (id: string) => {
    await aiApi.setDefaultProvider(id);
    setDefaultModelId((current) => current?.startsWith(`${id}:`) ? current : null);
    await reconcileProviders();
  }, [reconcileProviders]);

  return { providers, models, defaultModelId, loading, providersLoading, error, refreshProviders, addProvider, deleteProvider, setDefault, updateProvider, setDefaultProvider };
}
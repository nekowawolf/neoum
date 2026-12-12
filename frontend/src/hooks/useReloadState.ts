"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function isPageReload() {
  return typeof performance !== "undefined" && (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload";
}

// Navigation belongs to this tab and is restored only for an actual page reload.
export function useReloadState<T>(key: string, initialValue: T, isValid: (value: unknown) => value is T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined" || !isPageReload()) return initialValue;
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
      return isValid(saved) ? saved : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Navigation works without storage. */ }
  }, [key, value]);

  return [value, setValue];
}
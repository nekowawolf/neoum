"use client";

import { useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

/* Restore Browser Preferences Without Changing the Server's Initial Markup */
export function useStoredState<T>(key: string, initialValue: T, isValid: (value: unknown) => value is T): [T, Dispatch<SetStateAction<T>>] {
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initialValue;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      return isValid(stored) ? stored : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Keep navigation usable when browser storage is unavailable.
    }
  }, [hydrated, key, value]);

  return [hydrated ? value : initialValue, setValue];
}
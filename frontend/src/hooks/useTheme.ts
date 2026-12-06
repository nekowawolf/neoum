"use client";

import { useSyncExternalStore } from "react";
import { getThemePreference, setThemePreference, subscribeToTheme, type ThemePreference } from "@/utils/darkmode";

const serverSnapshot = (): ThemePreference => "system";

export function useTheme() {
  const theme = useSyncExternalStore(subscribeToTheme, getThemePreference, serverSnapshot);
  return { theme, setTheme: setThemePreference };
}
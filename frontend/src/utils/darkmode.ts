export type ThemePreference = "light" | "system" | "dark";

export const THEME_STORAGE_KEY = "neoum-theme";
const THEME_EVENT = "neoum-theme-change";
const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";

function isTheme(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

/* Apply Before Paint as Well as During Live OS and Settings Changes */
export const INITIAL_THEME_SCRIPT = `(function(){var t='system';try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');if(s==='light'||s==='dark'||s==='system')t=s}catch(e){}var r=document.documentElement;r.dataset.themePreference=t;r.classList.toggle('darkmode',t==='light'||(t==='system'&&!window.matchMedia('${SYSTEM_THEME_QUERY}').matches))})();`;

export function getThemePreference(): ThemePreference {
  const value = document.documentElement.dataset.themePreference;
  return isTheme(value) ? value : "system";
}

function applyTheme(preference: ThemePreference) {
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  root.classList.toggle("darkmode", preference === "light" || (preference === "system" && !window.matchMedia(SYSTEM_THEME_QUERY).matches));
}

export function setThemePreference(preference: ThemePreference) {
  applyTheme(preference);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // The selection still applies for this session when storage is unavailable.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

/* Keep System Mode Live and Synchronize Settings Across Browser Tabs */
export function subscribeToTheme(onChange: () => void) {
  const media = window.matchMedia(SYSTEM_THEME_QUERY);
  const onSystemChange = () => applyTheme(getThemePreference());
  const onStorageChange = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    applyTheme(isTheme(event.newValue) ? event.newValue : "system");
    onChange();
  };
  applyTheme(getThemePreference());
  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorageChange);
  window.addEventListener(THEME_EVENT, onChange);
  return () => {
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorageChange);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}
// CSS owns palette values. This module resolves, applies, and persists appearance.
export const THEMES = [
  { id: "yueying", name: "浅色", scheme: "light" },
  { id: "moye", name: "深色", scheme: "dark" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export type ThemePreference = "system" | ThemeId;
export const THEME_KEY = "umbra-theme-v3";
export const DEFAULT_THEME: ThemeId = "yueying";
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function isThemePreference(value: string | null | undefined): value is ThemePreference {
  return value === "system" || isThemeId(value);
}

export function detectSystemTheme(): ThemeId {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return DEFAULT_THEME;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "moye" : "yueying";
}

export function resolveTheme(preference: ThemePreference): ThemeId {
  return preference === "system" ? detectSystemTheme() : preference;
}

export function applyTheme(id: ThemeId) {
  const theme = THEMES.find((item) => item.id === id);
  if (!theme || typeof document === "undefined") return;
  const root = document.documentElement;
  // Retire inline values from the old JS palette writer during an in-place update.
  const legacy = new Set([
    "--paper",
    "--paper-2",
    "--card",
    "--ink",
    "--ink-soft",
    "--stone",
    "--line",
    "--pine",
    "--pine-fg",
    "--primary",
    "--primary-fg",
    "--primary-hover",
    "--moss",
    "--live",
    "--amber",
    "--rose",
    "--shadow-border",
  ]);
  for (const name of Array.from(root.style)) {
    if (legacy.has(name) || name.startsWith("--color-")) root.style.removeProperty(name);
  }
  root.dataset.theme = id;
  root.style.colorScheme = theme.scheme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim());
}

export function persistThemePreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, preference);
  } catch {
    /* storage may be unavailable */
  }
}

export function persistTheme(id: ThemeId) {
  persistThemePreference(id);
}

export function readStoredThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (isThemePreference(value)) return value;
    // Old decorative themes converge on their corresponding light/dark scheme.
    if (value === "yesong") return "moye";
  } catch {
    /* storage may be unavailable */
  }
  return DEFAULT_THEME_PREFERENCE;
}

export function readStoredTheme(): ThemeId {
  return resolveTheme(readStoredThemePreference());
}

export const THEME_BOOT_SCRIPT = `(function(){try{var v=localStorage.getItem(${JSON.stringify(THEME_KEY)});var t=(v==="yueying"||v==="moye")?v:(v==="yesong"?"moye":(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"moye":"yueying"));var r=document.documentElement;r.dataset.theme=t;r.style.colorScheme=t==="moye"?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="moye"?"#090c10":"#f8fafc");}catch(e){}})();`;

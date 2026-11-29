"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UmbraLive } from "@/components/umbra-live";
import {
  applyTheme,
  DEFAULT_THEME,
  DEFAULT_THEME_PREFERENCE,
  persistThemePreference,
  readStoredThemePreference,
  resolveTheme,
  type ThemeId,
  type ThemePreference,
} from "@/lib/theme";
import {
  I18nContext,
  persistLocalePreference,
  readInitialLocale,
  resolveLocale,
  setActiveLocale,
  t as translate,
  type Locale,
  type LocalePreference,
  type TranslateVars,
} from "@/lib/i18n";

const ThemeCtx = createContext<{
  theme: ThemeId;
  preference: ThemePreference;
  setTheme: (id: ThemeId) => void;
  setThemePreference: (pref: ThemePreference) => void;
}>({
  theme: DEFAULT_THEME,
  preference: DEFAULT_THEME_PREFERENCE,
  setTheme: () => undefined,
  setThemePreference: () => undefined,
});

export function useTheme() {
  return useContext(ThemeCtx);
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 20_000, refetchOnWindowFocus: false, retry: 0 },
          mutations: { retry: 0 },
        },
      }),
  );
  const [preferenceState, setThemePreferenceState] = useState<ThemePreference>(
    DEFAULT_THEME_PREFERENCE,
  );
  const [theme, setThemeState] = useState<ThemeId>(DEFAULT_THEME);
  const boot = readInitialLocale();
  const [preference, setPreferenceState] = useState<LocalePreference>(boot.preference);
  const [locale, setLocaleState] = useState<Locale>(boot.locale);

  useLayoutEffect(() => {
    const storedPref = readStoredThemePreference();
    const resolved = resolveTheme(storedPref);
    setThemePreferenceState(storedPref);
    setThemeState(resolved);
    applyTheme(resolved);
    const next = readInitialLocale();
    setPreferenceState(next.preference);
    setLocaleState(next.locale);
    setActiveLocale(next.locale);
  }, []);

  useEffect(() => {
    if (preferenceState !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const resolved = resolveTheme("system");
      setThemeState(resolved);
      applyTheme(resolved);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [preferenceState]);

  const setThemePreference = useCallback((next: ThemePreference) => {
    persistThemePreference(next);
    const resolved = resolveTheme(next);
    setThemePreferenceState(next);
    setThemeState(resolved);
    applyTheme(resolved);
  }, []);

  const setTheme = useCallback(
    (id: ThemeId) => {
      setThemePreference(id);
    },
    [setThemePreference],
  );

  const setPreference = useCallback((value: LocalePreference) => {
    persistLocalePreference(value);
    const resolved = resolveLocale(value);
    setActiveLocale(resolved);
    setPreferenceState(value);
    setLocaleState(resolved);
  }, []);

  const t = useCallback(
    (path: string, vars?: TranslateVars) => translate(path, vars, locale),
    [locale],
  );
  const i18n = useMemo(
    () => ({ locale, preference, setPreference, t }),
    [locale, preference, setPreference, t],
  );
  const themeValue = useMemo(
    () => ({ theme, preference: preferenceState, setTheme, setThemePreference }),
    [theme, preferenceState, setTheme, setThemePreference],
  );

  return (
    <QueryClientProvider client={client}>
      <I18nContext.Provider value={i18n}>
        <ThemeCtx.Provider value={themeValue}>
          <TooltipProvider>
            <UmbraLive>
              {children}
              <Toaster
                position="bottom-right"
                toastOptions={{
                  className: "font-sans !bg-card !text-ink !border-line shadow-popover",
                }}
              />
            </UmbraLive>
          </TooltipProvider>
        </ThemeCtx.Provider>
      </I18nContext.Provider>
    </QueryClientProvider>
  );
}

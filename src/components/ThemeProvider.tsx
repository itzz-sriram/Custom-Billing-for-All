"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  DEFAULT_PREFERENCES,
  GLOBAL_PREF_KEY,
  resolveTheme,
  type AccentColor,
  type DensityMode,
  type ThemeMode,
} from "@/lib/preferences";
import { Icon } from "@/components/icons";

type ThemeContextValue = {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  accent: AccentColor;
  density: DensityMode;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentColor) => void;
  setDensity: (density: DensityMode) => void;
  resetAppearance: () => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_PREFERENCES.theme,
  resolvedTheme: "light",
  accent: DEFAULT_PREFERENCES.accent,
  density: DEFAULT_PREFERENCES.density,
  setTheme: () => {},
  setAccent: () => {},
  setDensity: () => {},
  resetAppearance: () => {},
});

function persistGlobal(next: { theme: ThemeMode; accent: AccentColor; density: DensityMode }) {
  try {
    localStorage.setItem(GLOBAL_PREF_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private browsing, etc.)
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(DEFAULT_PREFERENCES.theme);
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");
  const [accent, setAccentState] = useState<AccentColor>(DEFAULT_PREFERENCES.accent);
  const [density, setDensityState] = useState<DensityMode>(DEFAULT_PREFERENCES.density);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const apply = () => {
      const r = resolveTheme(theme);
      setResolvedTheme(r);
      document.documentElement.dataset.theme = r;
      document.documentElement.dataset.accent = accent;
      document.documentElement.dataset.density = density;
    };
    if (!hydrated) {
      try {
        const raw = localStorage.getItem(GLOBAL_PREF_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<{ theme: ThemeMode; accent: AccentColor; density: DensityMode }>;
          const nextTheme =
            parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system" ? parsed.theme : theme;
          const nextAccent =
            parsed.accent === "forest" || parsed.accent === "ocean" || parsed.accent === "slate" || parsed.accent === "plum" || parsed.accent === "amber"
              ? parsed.accent
              : accent;
          const nextDensity = parsed.density === "comfortable" || parsed.density === "compact" ? parsed.density : density;
          queueMicrotask(() => {
            setThemeState(nextTheme);
            setAccentState(nextAccent);
            setDensityState(nextDensity);
            setHydrated(true);
          });
          return;
        }
      } catch {
        // ignore malformed storage
      }
      queueMicrotask(() => setHydrated(true));
      return;
    }
    apply();
    persistGlobal({ theme, accent, density });

    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = () => apply();
      mq.addEventListener("change", handler);
      return () => mq.removeEventListener("change", handler);
    }
  }, [theme, accent, density, hydrated]);

  const setTheme = useCallback((next: ThemeMode) => setThemeState(next), []);
  const setAccent = useCallback((next: AccentColor) => setAccentState(next), []);
  const setDensity = useCallback((next: DensityMode) => setDensityState(next), []);
  const resetAppearance = useCallback(() => {
    setThemeState(DEFAULT_PREFERENCES.theme);
    setAccentState(DEFAULT_PREFERENCES.accent);
    setDensityState(DEFAULT_PREFERENCES.density);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, accent, density, setTheme, setAccent, setDensity, resetAppearance }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeQuickToggle({ className = "" }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const next: ThemeMode = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
  const icon = theme === "light" ? "sun" : theme === "dark" ? "moon" : "monitor";
  const label = theme === "light" ? "Light theme" : theme === "dark" ? "Dark theme" : "System theme";

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className={`btn btn-ghost btn-sm px-2.5 ${className}`}
      title={`${label} (click for ${next})`}
      aria-label={`Switch theme, currently ${label}`}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

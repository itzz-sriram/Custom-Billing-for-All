"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type AccentPreset = "forest" | "indigo" | "ocean" | "slate";
export type DisplayDensity = "comfortable" | "compact";

type ThemeContextValue = {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  accent: AccentPreset;
  density: DisplayDensity;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentPreset) => void;
  setDensity: (density: DisplayDensity) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const KEY_THEME = "ub_theme";
const KEY_ACCENT = "ub_accent";
const KEY_DENSITY = "ub_density";

function getSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyAttributes(resolved: "light" | "dark", accent: AccentPreset, density: DisplayDensity) {
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-accent", accent);
  root.setAttribute("data-density", density);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");
  const [accent, setAccentState] = useState<AccentPreset>("forest");
  const [density, setDensityState] = useState<DisplayDensity>("comfortable");

  useEffect(() => {
    const id = window.setTimeout(() => {
      const savedTheme = (localStorage.getItem(KEY_THEME) as ThemeMode | null) ?? "light";
      const savedAccent = (localStorage.getItem(KEY_ACCENT) as AccentPreset | null) ?? "forest";
      const savedDensity = (localStorage.getItem(KEY_DENSITY) as DisplayDensity | null) ?? "comfortable";
      const safeTheme: ThemeMode = ["light", "dark", "system"].includes(savedTheme) ? savedTheme : "light";
      const safeAccent: AccentPreset = ["forest", "indigo", "ocean", "slate"].includes(savedAccent) ? savedAccent : "forest";
      const safeDensity: DisplayDensity = ["comfortable", "compact"].includes(savedDensity) ? savedDensity : "comfortable";
      const resolved = safeTheme === "system" ? getSystemTheme() : safeTheme;
      setThemeState(safeTheme);
      setResolvedTheme(resolved);
      setAccentState(safeAccent);
      setDensityState(safeDensity);
      applyAttributes(resolved, safeAccent, safeDensity);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      const next = mq.matches ? "dark" : "light";
      setResolvedTheme(next);
      applyAttributes(next, accent, density);
    };
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [theme, accent, density]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      const resolved = next === "system" ? getSystemTheme() : next;
      setThemeState(next);
      setResolvedTheme(resolved);
      try {
        localStorage.setItem(KEY_THEME, next);
      } catch {
        // ignore storage errors
      }
      applyAttributes(resolved, accent, density);
    },
    [accent, density],
  );

  const setAccent = useCallback(
    (next: AccentPreset) => {
      setAccentState(next);
      try {
        localStorage.setItem(KEY_ACCENT, next);
      } catch {
        // ignore
      }
      applyAttributes(resolvedTheme, next, density);
    },
    [resolvedTheme, density],
  );

  const setDensity = useCallback(
    (next: DisplayDensity) => {
      setDensityState(next);
      try {
        localStorage.setItem(KEY_DENSITY, next);
      } catch {
        // ignore
      }
      applyAttributes(resolvedTheme, accent, next);
    },
    [resolvedTheme, accent],
  );

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, accent, density, setTheme, setAccent, setDensity }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: "light" as ThemeMode,
      resolvedTheme: "light" as const,
      accent: "forest" as AccentPreset,
      density: "comfortable" as DisplayDensity,
      setTheme: () => {},
      setAccent: () => {},
      setDensity: () => {},
    };
  }
  return ctx;
}

export const ACCENT_OPTIONS: { id: AccentPreset; label: string; swatch: string }[] = [
  { id: "forest", label: "Forest Green", swatch: "#12372a" },
  { id: "indigo", label: "Royal Indigo", swatch: "#273270" },
  { id: "ocean", label: "Ocean Teal", swatch: "#0f4c5c" },
  { id: "slate", label: "Charcoal Slate", swatch: "#1f2937" },
];

/** Safe personal UI preferences (theme, accent, density, sidebar, dashboard widgets). No financial or sensitive data. */

export type ThemeMode = "light" | "dark" | "system";
export type AccentColor = "forest" | "ocean" | "slate" | "plum" | "amber";
export type DensityMode = "comfortable" | "compact";
export type PosViewMode = "grid" | "list";

export type AccentPreset = {
  id: AccentColor;
  label: string;
  swatch: string;
  description: string;
};

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "forest", label: "Forest", swatch: "#12372a", description: "Calm ledger green (default)" },
  { id: "ocean", label: "Ocean", swatch: "#0f4c5c", description: "Crisp deep teal-blue" },
  { id: "slate", label: "Indigo", swatch: "#2c3a6e", description: "Modern corporate indigo" },
  { id: "plum", label: "Plum", swatch: "#542a4e", description: "Warm boutique plum" },
  { id: "amber", label: "Copper", swatch: "#6b3e1b", description: "Earthy artisan copper" },
];

export type DashboardWidgetId =
  | "kpis"
  | "secondary_kpis"
  | "trend"
  | "counter"
  | "recent_docs"
  | "activity"
  | "checklist";

export type DashboardWidgetDef = {
  id: DashboardWidgetId;
  label: string;
  description: string;
};

export const DASHBOARD_WIDGETS: DashboardWidgetDef[] = [
  { id: "checklist", label: "Getting started checklist", description: "Quick setup guide for new workspaces" },
  { id: "kpis", label: "Key metrics", description: "Net sales, collections, receivables and GST" },
  { id: "secondary_kpis", label: "Stock & margin summary", description: "Contribution estimate, stock value and low-stock count" },
  { id: "trend", label: "7-day sales chart", description: "Daily invoice totals for this branch" },
  { id: "counter", label: "Counter shift status", description: "Open register info and quick launch" },
  { id: "recent_docs", label: "Recent documents", description: "Latest invoices and drafts" },
  { id: "activity", label: "Activity feed", description: "Recent audited events" },
];

export type UiPreferences = {
  theme: ThemeMode;
  accent: AccentColor;
  density: DensityMode;
  sidebarCollapsed: boolean;
  favorites: string[];
  dashboardWidgets: DashboardWidgetId[];
  posView: PosViewMode;
  hideChecklist: boolean;
};

export const DEFAULT_PREFERENCES: UiPreferences = {
  theme: "light",
  accent: "forest",
  density: "comfortable",
  sidebarCollapsed: false,
  favorites: [],
  dashboardWidgets: ["checklist", "kpis", "secondary_kpis", "trend", "counter", "recent_docs", "activity"],
  posView: "grid",
  hideChecklist: false,
};

export const GLOBAL_PREF_KEY = "ub:global-ui";

export function tenantPrefKey(userEmail: string, tenantSlug: string): string {
  return `ub:prefs:${userEmail.toLowerCase()}:${tenantSlug}`;
}

export function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

/** Tiny inline script executed before first paint to prevent light/dark flicker. */
export const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem('${GLOBAL_PREF_KEY}');var p=raw?JSON.parse(raw):{};var m=p.theme||'light';var t=m==='dark'?'dark':m==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):'light';document.documentElement.dataset.theme=t;document.documentElement.dataset.accent=p.accent||'forest';document.documentElement.dataset.density=p.density||'comfortable';}catch(e){document.documentElement.dataset.theme='light';document.documentElement.dataset.accent='forest';}})();`;

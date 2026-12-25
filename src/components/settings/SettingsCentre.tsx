"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { ACCENT_OPTIONS, useTheme, type DisplayDensity, type ThemeMode } from "@/components/ThemeProvider";

export type SettingsTab = {
  id: string;
  label: string;
  description: string;
  icon: string;
  keywords: string;
  content: ReactNode;
};

export function AppearancePanel() {
  const { theme, accent, density, setTheme, setAccent, setDensity } = useTheme();
  const [savedNotice, setSavedNotice] = useState(false);

  function flashSaved() {
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl text-ink">Appearance &amp; personal preferences</h2>
          <p className="mt-1 text-xs text-ink-faint">These preferences are personal to your browser and autosave immediately without affecting other staff or financial records.</p>
        </div>
        {savedNotice ? <span className="chip chip-green">Saved automatically</span> : null}
      </div>

      {/* Theme */}
      <div>
        <p className="label">Theme</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
          {(
            [
              { id: "light", label: "Light", icon: "sun", desc: "Bright neutral canvas" },
              { id: "dark", label: "Dark", icon: "moon", desc: "Low-glare night mode" },
              { id: "system", label: "System", icon: "monitor", desc: "Matches your device" },
            ] as { id: ThemeMode; label: string; icon: string; desc: string }[]
          ).map((opt) => {
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTheme(opt.id);
                  flashSaved();
                }}
                className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${
                  active ? "border-[var(--primary)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <Icon name={opt.icon} className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                <span>
                  <span className="block text-sm font-semibold text-ink">{opt.label}</span>
                  <span className="block text-xs text-ink-faint">{opt.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Accent Color */}
      <div>
        <p className="label">Brand accent colour</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {ACCENT_OPTIONS.map((opt) => {
            const active = accent === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setAccent(opt.id);
                  flashSaved();
                }}
                className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                  active ? "border-[var(--primary)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="h-6 w-6 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: opt.swatch }} />
                <span className="text-sm font-semibold text-ink">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Display Density */}
      <div>
        <p className="label">Table &amp; list density</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
          {(
            [
              { id: "comfortable", label: "Comfortable", desc: "Extra breathing room for touchscreens and tablets" },
              { id: "compact", label: "Compact", desc: "Fit more rows on desktop monitors" },
            ] as { id: DisplayDensity; label: string; desc: string }[]
          ).map((opt) => {
            const active = density === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setDensity(opt.id);
                  flashSaved();
                }}
                className={`rounded-2xl border p-3.5 text-left transition ${
                  active ? "border-[var(--primary)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="block text-sm font-semibold text-ink">{opt.label}</span>
                <span className="block text-xs text-ink-faint">{opt.desc}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function SettingsCentre({
  tabs,
  initialTab,
}: {
  tabs: SettingsTab[];
  initialTab?: string;
}) {
  const validInitial = tabs.find((t) => t.id === initialTab)?.id ?? tabs[0]?.id ?? "";
  const [activeId, setActiveId] = useState(validInitial);
  const [prevInitial, setPrevInitial] = useState(initialTab);
  const [search, setSearch] = useState("");

  if (prevInitial !== initialTab) {
    setPrevInitial(initialTab);
    if (initialTab && tabs.some((t) => t.id === initialTab)) {
      setActiveId(initialTab);
    }
  }

  const q = search.trim().toLowerCase();
  const visibleTabs = q
    ? tabs.filter(
        (t) =>
          t.label.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.keywords.toLowerCase().includes(q),
      )
    : tabs;

  const activeTab = tabs.find((t) => t.id === activeId) ?? visibleTabs[0] ?? tabs[0];

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-3">
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search settings…"
            className="field field-sm pl-9"
            aria-label="Search settings"
          />
        </div>
        <nav aria-label="Settings sections" className="flex gap-1.5 overflow-x-auto lg:flex-col lg:overflow-visible">
          {visibleTabs.map((tab) => {
            const active = activeTab?.id === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveId(tab.id)}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition lg:w-full ${
                  active
                    ? "bg-[var(--primary)] font-semibold text-white"
                    : "text-ink-soft hover:bg-[var(--surface-hover)] hover:text-ink"
                }`}
              >
                <Icon name={tab.icon} className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
          {visibleTabs.length === 0 ? (
            <p className="px-3 py-4 text-xs text-ink-faint">No settings match &ldquo;{search}&rdquo;.</p>
          ) : null}
        </nav>
      </aside>

      <section className="card p-5 sm:p-6">
        {activeTab ? activeTab.content : null}
      </section>
    </div>
  );
}

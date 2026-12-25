"use client";

import { useTheme } from "@/components/ThemeProvider";
import { Icon } from "@/components/icons";
import { ACCENT_PRESETS, type DensityMode, type ThemeMode } from "@/lib/preferences";

const THEMES: { id: ThemeMode; label: string; icon: string; desc: string }[] = [
  { id: "light", label: "Light", icon: "sun", desc: "Clean bright paper surface" },
  { id: "dark", label: "Dark", icon: "moon", desc: "Easy on the eyes in low light" },
  { id: "system", label: "System", icon: "monitor", desc: "Match your device setting" },
];

const DENSITIES: { id: DensityMode; label: string; desc: string }[] = [
  { id: "comfortable", label: "Comfortable", desc: "Relaxed spacing ideal for touchscreens and tablets" },
  { id: "compact", label: "Compact", desc: "Tighter table rows to fit more data on smaller screens" },
];

export default function AppearanceSettings() {
  const { theme, accent, density, setTheme, setAccent, setDensity, resetAppearance } = useTheme();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink">Appearance &amp; personal preferences</h2>
          <p className="mt-1 max-w-2xl text-[0.8rem] leading-relaxed text-ink-faint">
            These safe personal preferences autosave immediately in this browser. They change only how the workspace
            looks for you — never pricing, tax rules, or permissions.
          </p>
        </div>
        <button type="button" onClick={resetAppearance} className="btn btn-outline btn-sm">
          <Icon name="refresh" className="h-3.5 w-3.5" /> Reset appearance
        </button>
      </div>

      <div>
        <p className="label">Theme mode</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {THEMES.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                aria-pressed={active}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  active
                    ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)]"
                    : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                }`}
              >
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                    active ? "bg-[var(--ub-accent)] text-white" : "bg-[var(--ub-surface-2)] text-ink-soft"
                  }`}
                >
                  <Icon name={t.icon} className="h-4.5 w-4.5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink">{t.label}</span>
                  <span className="mt-0.5 block text-[0.74rem] text-ink-faint">{t.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="label">Brand accent colour</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {ACCENT_PRESETS.map((preset) => {
            const active = accent === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setAccent(preset.id)}
                aria-pressed={active}
                className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)]"
                    : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                }`}
              >
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/40 text-white shadow-xs"
                  style={{ backgroundColor: preset.swatch }}
                >
                  {active ? <Icon name="check" className="h-3.5 w-3.5" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{preset.label}</span>
                  <span className="block truncate text-[0.68rem] text-ink-faint">{preset.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="label">Display density</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {DENSITIES.map((d) => {
            const active = density === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setDensity(d.id)}
                aria-pressed={active}
                className={`rounded-2xl border p-4 text-left transition ${
                  active
                    ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)]"
                    : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                }`}
              >
                <span className="block text-sm font-semibold text-ink">{d.label}</span>
                <span className="mt-0.5 block text-[0.74rem] text-ink-faint">{d.desc}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

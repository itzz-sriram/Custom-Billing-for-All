"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import {
  DASHBOARD_WIDGETS,
  DEFAULT_PREFERENCES,
  tenantPrefKey,
  type DashboardWidgetId,
  type UiPreferences,
} from "@/lib/preferences";

type Props = {
  userEmail: string;
  tenantSlug: string;
  availableWidgets: DashboardWidgetId[];
  slots: Partial<Record<DashboardWidgetId, ReactNode>>;
};

export default function DashboardLayoutClient({ userEmail, tenantSlug, availableWidgets, slots }: Props) {
  const storageKey = tenantPrefKey(userEmail, tenantSlug);
  const [visible, setVisible] = useState<DashboardWidgetId[]>(availableWidgets);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UiPreferences>;
        if (Array.isArray(parsed.dashboardWidgets) && parsed.dashboardWidgets.length > 0) {
          const filtered = parsed.dashboardWidgets.filter((id) => availableWidgets.includes(id));
          queueMicrotask(() => setVisible(filtered));
        }
      }
    } catch {
      // ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  function save(next: DashboardWidgetId[]) {
    setVisible(next);
    try {
      const raw = localStorage.getItem(storageKey);
      const prev = raw ? (JSON.parse(raw) as Partial<UiPreferences>) : DEFAULT_PREFERENCES;
      localStorage.setItem(storageKey, JSON.stringify({ ...DEFAULT_PREFERENCES, ...prev, dashboardWidgets: next }));
    } catch {
      // ignore storage errors
    }
  }

  function toggle(id: DashboardWidgetId) {
    save(visible.includes(id) ? visible.filter((x) => x !== id) : [...visible, id]);
  }

  function reset() {
    save(availableWidgets);
  }

  const show = (id: DashboardWidgetId) => availableWidgets.includes(id) && visible.includes(id) && Boolean(slots[id]);

  return (
    <div className="space-y-5">
      <div className="no-print flex justify-end">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="btn btn-ghost btn-sm text-ink-faint hover:text-ink"
        >
          <Icon name="sliders" className="h-3.5 w-3.5" />
          {open ? "Done customizing" : "Customize view"}
        </button>
      </div>

      {open ? (
        <div className="no-print card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">Personalize your dashboard</h2>
              <p className="text-[0.75rem] text-ink-faint">
                Show or hide widgets for this workspace. Only widgets allowed for your role are listed.
              </p>
            </div>
            <button type="button" onClick={reset} className="btn btn-outline btn-sm">
              <Icon name="refresh" className="h-3.5 w-3.5" /> Reset defaults
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {DASHBOARD_WIDGETS.filter((w) => availableWidgets.includes(w.id)).map((w) => {
              const checked = visible.includes(w.id);
              return (
                <label
                  key={w.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                    checked
                      ? "border-[var(--ub-accent)]/40 bg-[var(--ub-highlight-soft)]/60"
                      : "border-[var(--ub-line)] bg-[var(--ub-surface-2)] opacity-75"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(w.id)}
                    className="mt-0.5 h-4 w-4 accent-[var(--ub-accent)]"
                  />
                  <span>
                    <span className="block text-[0.8rem] font-semibold text-ink">{w.label}</span>
                    <span className="block text-[0.7rem] text-ink-faint">{w.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      {show("checklist") ? slots.checklist : null}
      {show("kpis") ? slots.kpis : null}
      {show("secondary_kpis") ? slots.secondary_kpis : null}

      {show("trend") || show("counter") ? (
        <div
          className={`grid gap-5 ${
            show("trend") && show("counter") ? "xl:grid-cols-[1.3fr_0.7fr]" : "grid-cols-1"
          }`}
        >
          {show("trend") ? slots.trend : null}
          {show("counter") ? slots.counter : null}
        </div>
      ) : null}

      {show("recent_docs") || show("activity") ? (
        <div
          className={`grid gap-5 ${
            show("recent_docs") && show("activity") ? "xl:grid-cols-[1.3fr_0.7fr]" : "grid-cols-1"
          }`}
        >
          {show("recent_docs") ? slots.recent_docs : null}
          {show("activity") ? slots.activity : null}
        </div>
      ) : null}
    </div>
  );
}

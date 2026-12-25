"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { ProgressBar } from "@/components/ui";

export type DashboardWidgetDef = {
  id: string;
  label: string;
  node: ReactNode;
};

export type ChecklistStep = {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  href: string;
};

type SavedPref = {
  order: string[];
  hidden: string[];
};

const STORAGE_PREFIX = "ub_dash_layout_";

export function GettingStartedCard({
  steps,
  storageKey,
  welcome,
}: {
  steps: ChecklistStep[];
  storageKey: string;
  welcome?: boolean;
}) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (!welcome && localStorage.getItem(`ub_checklist_hide_${storageKey}`) === "1") {
          setDismissed(true);
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [storageKey, welcome]);

  const completed = steps.filter((s) => s.done).length;
  if (dismissed || (completed === steps.length && !welcome)) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(`ub_checklist_hide_${storageKey}`, "1");
    } catch {
      // ignore
    }
  }

  return (
    <section className="card mb-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="chip chip-lime">Getting started</span>
          <h2 className="mt-2 font-display text-xl text-ink">
            {completed === steps.length ? "Your workspace is ready!" : "Set up your business in a few minutes"}
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            {completed} of {steps.length} steps completed.
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss}>
          Dismiss
        </button>
      </div>
      <div className="mt-3">
        <ProgressBar value={completed} max={steps.length} label="Setup progress" />
      </div>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => (
          <Link
            key={step.id}
            href={step.href}
            className={`flex items-start gap-2.5 rounded-xl border p-3 transition ${
              step.done
                ? "border-[var(--border-subtle)] bg-[var(--surface-2)] opacity-75"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--primary)]"
            }`}
          >
            <span
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                step.done ? "bg-[var(--primary)] text-white" : "border border-[var(--border-strong)] text-transparent"
              }`}
            >
              <Icon name="check" className="h-3 w-3" />
            </span>
            <span className="min-w-0">
              <span className={`block text-xs font-semibold ${step.done ? "line-through text-ink-faint" : "text-ink"}`}>
                {step.label}
              </span>
              <span className="mt-0.5 block text-[0.7rem] leading-snug text-ink-faint">{step.hint}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function DashboardCustomizer({
  storageKey,
  widgets,
}: {
  storageKey: string;
  widgets: DashboardWidgetDef[];
}) {
  const defaultOrder = widgets.map((w) => w.id);
  const [order, setOrder] = useState<string[]>(defaultOrder);
  const [hidden, setHidden] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
        if (!raw) return;
        const parsed = JSON.parse(raw) as SavedPref;
        if (Array.isArray(parsed.order)) {
          const valid = parsed.order.filter((id) => defaultOrder.includes(id));
          const missing = defaultOrder.filter((id) => !valid.includes(id));
          setOrder([...valid, ...missing]);
        }
        if (Array.isArray(parsed.hidden)) {
          setHidden(parsed.hidden.filter((id) => defaultOrder.includes(id)));
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  function persist(nextOrder: string[], nextHidden: string[]) {
    setOrder(nextOrder);
    setHidden(nextHidden);
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify({ order: nextOrder, hidden: nextHidden }));
    } catch {
      // ignore
    }
  }

  function move(id: string, delta: -1 | 1) {
    const idx = order.indexOf(id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const next = [...order];
    [next[idx], next[target]] = [next[target], next[idx]];
    persist(next, hidden);
  }

  function toggle(id: string) {
    const nextHidden = hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
    persist(order, nextHidden);
  }

  function reset() {
    persist(defaultOrder, []);
    setEditing(false);
  }

  const widgetMap = new Map(widgets.map((w) => [w.id, w]));
  const visibleWidgets = order.filter((id) => !hidden.includes(id)).map((id) => widgetMap.get(id)).filter((w): w is DashboardWidgetDef => Boolean(w));

  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="btn btn-ghost btn-sm text-ink-faint"
        >
          <Icon name="sliders" className="h-3.5 w-3.5" />
          {editing ? "Done customizing" : "Customize dashboard"}
        </button>
      </div>

      {editing ? (
        <div className="card mb-5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
            <div>
              <p className="text-sm font-semibold text-ink">Personalize your dashboard</p>
              <p className="text-xs text-ink-faint">Show, hide, or reorder sections for your account on this device.</p>
            </div>
            <button type="button" onClick={reset} className="btn btn-outline btn-sm">
              <Icon name="refresh" className="h-3.5 w-3.5" /> Reset to defaults
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {order.map((id, idx) => {
              const def = widgetMap.get(id);
              if (!def) return null;
              const isHidden = hidden.includes(id);
              return (
                <li
                  key={id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm"
                >
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!isHidden}
                      onChange={() => toggle(id)}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                    <span className={isHidden ? "text-ink-faint line-through" : "font-medium text-ink"}>{def.label}</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => move(id, -1)}
                      disabled={idx === 0}
                      className="btn btn-ghost btn-sm px-2"
                      aria-label={`Move ${def.label} up`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => move(id, 1)}
                      disabled={idx === order.length - 1}
                      className="btn btn-ghost btn-sm px-2"
                      aria-label={`Move ${def.label} down`}
                    >
                      ↓
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="space-y-5">
        {visibleWidgets.map((w) => (
          <div key={w.id}>{w.node}</div>
        ))}
      </div>
    </div>
  );
}

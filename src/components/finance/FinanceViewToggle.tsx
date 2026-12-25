"use client";

import { useState, type ReactNode } from "react";

export default function FinanceViewToggle({
  defaultMode = "simple",
  simpleView,
  advancedView,
  canViewAdvanced,
}: {
  defaultMode?: "simple" | "advanced";
  simpleView: ReactNode;
  advancedView: ReactNode;
  canViewAdvanced: boolean;
}) {
  const [mode, setMode] = useState<"simple" | "advanced">(canViewAdvanced ? defaultMode : "simple");

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-2">
        <div className="flex gap-1.5" role="tablist" aria-label="Accounting view">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "simple"}
            onClick={() => setMode("simple")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              mode === "simple" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint hover:text-ink"
            }`}
          >
            Simple overview
          </button>
          {canViewAdvanced ? (
            <button
              type="button"
              role="tab"
              aria-selected={mode === "advanced"}
              onClick={() => setMode("advanced")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                mode === "advanced" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint hover:text-ink"
              }`}
            >
              Advanced accounting
            </button>
          ) : null}
        </div>
        <span className="px-2 text-xs text-ink-faint">
          {mode === "simple"
            ? "Plain-language summary of income, collections, dues & profit"
            : "Double-entry trial balance, journal entries & fiscal periods"}
        </span>
      </div>

      {mode === "simple" ? simpleView : advancedView}
    </div>
  );
}

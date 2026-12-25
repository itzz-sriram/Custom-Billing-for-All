"use client";

import { useState, type ReactNode } from "react";

export default function FinanceViewSwitch({
  defaultView = "simple",
  simpleContent,
  advancedContent,
}: {
  defaultView?: "simple" | "advanced";
  simpleContent: ReactNode;
  advancedContent: ReactNode;
}) {
  const [view, setView] = useState<"simple" | "advanced">(defaultView);

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface)] p-3">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Accounting view">
          <button
            type="button"
            role="tab"
            aria-selected={view === "simple"}
            onClick={() => setView("simple")}
            className={`rounded-full px-3.5 py-1.5 text-[0.78rem] font-semibold transition ${
              view === "simple" ? "bg-[var(--ub-accent)] text-white" : "text-ink-soft hover:bg-[var(--ub-surface-hover)]"
            }`}
          >
            Simple view
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "advanced"}
            onClick={() => setView("advanced")}
            className={`rounded-full px-3.5 py-1.5 text-[0.78rem] font-semibold transition ${
              view === "advanced" ? "bg-[var(--ub-accent)] text-white" : "text-ink-soft hover:bg-[var(--ub-surface-hover)]"
            }`}
          >
            Advanced accounting
          </button>
        </div>
        <p className="text-[0.72rem] text-ink-faint">
          {view === "simple"
            ? "Plain-language summary of revenue, costs and profit."
            : "Trial balance, fiscal periods and double-entry journal lines."}
        </p>
      </div>

      {view === "simple" ? simpleContent : advancedContent}
    </div>
  );
}

"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";

export type SettingsTab = {
  id: string;
  label: string;
  icon: string;
  keywords: string;
  content: ReactNode;
};

export default function SettingsHub({ tabs }: { tabs: SettingsTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? "general");
  const [search, setSearch] = useState("");

  const filteredTabs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter((t) => `${t.label} ${t.keywords}`.toLowerCase().includes(q));
  }, [tabs, search]);

  const active = filteredTabs.find((t) => t.id === activeId) ?? filteredTabs[0] ?? tabs[0];

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-3">
        <div className="flex items-center gap-2 rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface)] px-3 py-2">
          <Icon name="search" className="h-4 w-4 shrink-0 text-ink-faint" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a setting…"
            className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
            aria-label="Filter settings categories"
          />
        </div>

        <nav className="flex flex-row gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible" aria-label="Settings categories">
          {filteredTabs.map((tab) => {
            const isActive = active?.id === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveId(tab.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition lg:w-full ${
                  isActive
                    ? "bg-[var(--ub-accent)] text-white shadow-xs"
                    : "text-ink-soft hover:bg-[var(--ub-surface)] hover:text-ink"
                }`}
              >
                <Icon name={tab.icon} className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
          {filteredTabs.length === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-faint">No matching categories.</p>
          ) : null}
        </nav>
      </aside>

      <div className="card min-w-0 p-5 sm:p-6">
        {active?.content}
      </div>
    </div>
  );
}

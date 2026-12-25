"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { apiRequest } from "@/lib/client";
import type { NavGroup } from "@/lib/nav";

type RemoteResult = {
  kind: "item" | "customer" | "supplier" | "invoice";
  id: string;
  title: string;
  subtitle: string;
  href: string;
};

type PaletteEntry = {
  key: string;
  group: string;
  title: string;
  subtitle: string;
  href: string;
  icon: string;
};

const KIND_META: Record<RemoteResult["kind"], { group: string; icon: string }> = {
  item: { group: "Products & services", icon: "boxes" },
  customer: { group: "Customers", icon: "users" },
  supplier: { group: "Suppliers", icon: "truck" },
  invoice: { group: "Invoices", icon: "receipt" },
};

export default function GlobalSearch({
  tenantSlug,
  nav,
  open,
  onClose,
}: {
  tenantSlug: string;
  nav: NavGroup[];
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<RemoteResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      setQuery("");
      setRemote([]);
      setActiveIndex(0);
      inputRef.current?.focus();
    }, 0);
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      queueMicrotask(() => {
        setRemote([]);
        setLoading(false);
      });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiRequest<{ results: RemoteResult[] }>(
          `/api/v1/search?q=${encodeURIComponent(q)}`,
          { tenantSlug },
        );
        if (!cancelled) {
          setRemote(res.results ?? []);
          setActiveIndex(0);
        }
      } catch {
        if (!cancelled) setRemote([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, tenantSlug]);

  const pageEntries = useMemo<PaletteEntry[]>(() => {
    const all: PaletteEntry[] = [];
    for (const g of nav) {
      for (const item of g.items) {
        all.push({
          key: `page:${item.href}`,
          group: g.label,
          title: item.label,
          subtitle: `Go to ${g.label}`,
          href: item.href,
          icon: item.icon,
        });
      }
    }
    all.push({
      key: "page:/select-business",
      group: "Workspace",
      title: "Switch business",
      subtitle: "Change active tenant workspace",
      href: "/select-business",
      icon: "building",
    });
    all.push({
      key: "page:/help",
      group: "Workspace",
      title: "Help & limits",
      subtitle: "Documentation, known limits and support",
      href: "/help",
      icon: "help",
    });
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((entry) => {
      const text = `${entry.title} ${entry.subtitle} ${entry.group}`.toLowerCase();
      if (text.includes(q)) return true;
      const matchingNav = nav.flatMap((g) => g.items).find((i) => `page:${i.href}` === entry.key);
      return Boolean(matchingNav?.keywords?.toLowerCase().includes(q));
    });
  }, [nav, query]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const r: PaletteEntry[] = remote.map((item) => ({
      key: `${item.kind}:${item.id}`,
      group: KIND_META[item.kind].group,
      title: item.title,
      subtitle: item.subtitle,
      href: item.href,
      icon: KIND_META[item.kind].icon,
    }));
    return [...r, ...pageEntries];
  }, [remote, pageEntries]);

  function selectEntry(entry: PaletteEntry) {
    onClose();
    router.push(entry.href);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (entries.length ? (prev - 1 + entries.length) % entries.length : 0));
    } else if (event.key === "Enter" && entries[activeIndex]) {
      event.preventDefault();
      selectEntry(entries[activeIndex]);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
    >
      <button
        type="button"
        aria-label="Close search"
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-xs"
      />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[var(--ub-line)] px-4 py-3">
          <Icon name="search" className="h-4.5 w-4.5 shrink-0 text-ink-faint" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search products, customers, invoices, pages…"
            className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
            aria-label="Search workspace"
          />
          {loading ? <span className="text-[0.72rem] text-ink-faint">Searching…</span> : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--ub-line)] px-1.5 py-0.5 text-[0.68rem] font-semibold text-ink-faint hover:text-ink"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-ink-faint">
              No matching pages or records for “{query}”.
            </div>
          ) : (
            <ul role="listbox" className="space-y-0.5">
              {entries.map((entry, idx) => {
                const active = idx === activeIndex;
                return (
                  <li key={entry.key} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectEntry(entry)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                        active ? "bg-[var(--ub-highlight-soft)] text-ink" : "text-ink-soft hover:bg-[var(--ub-surface-hover)]"
                      }`}
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[var(--ub-line)] bg-[var(--ub-surface)] text-ink-soft">
                        <Icon name={entry.icon} className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{entry.title}</span>
                        <span className="block truncate text-[0.72rem] text-ink-faint">{entry.subtitle}</span>
                      </span>
                      <span className="hidden shrink-0 rounded-full bg-[var(--ub-surface-2)] px-2 py-0.5 text-[0.65rem] font-semibold text-ink-faint sm:inline">
                        {entry.group}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--ub-line)] bg-[var(--ub-surface-2)] px-4 py-2 text-[0.68rem] text-ink-faint">
          <span>Use ↑ ↓ to navigate, Enter to open</span>
          <span>Permission-filtered results</span>
        </div>
      </div>
    </div>
  );
}

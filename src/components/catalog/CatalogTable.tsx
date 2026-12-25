"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatMoney, formatQty } from "@/lib/money";
import { Chip } from "@/components/ui";
import { Icon } from "@/components/icons";

export type CatalogRow = {
  variantId: string;
  itemId: string;
  itemName: string;
  variantName: string;
  type: string;
  category: string;
  sku: string;
  unitCode: string;
  taxName: string;
  salePrice: string;
  purchaseCost: string | null;
  reorderLevel: string;
  barcode: string | null;
  status: string;
  trackStock: boolean;
  onHand: string | null;
  available: string | null;
};

export default function CatalogTable({
  slug,
  rows,
  canWrite,
  canArchive,
  canCost,
  showStock,
  currency,
}: {
  slug: string;
  rows: CatalogRow[];
  canWrite: boolean;
  canArchive: boolean;
  canCost: boolean;
  showStock: boolean;
  currency: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "product" | "service" | "archived">("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [reorder, setReorder] = useState("");
  const [barcode, setBarcode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "product" && (r.type !== "product" || r.status !== "active")) return false;
      if (filter === "service" && (r.type !== "service" || r.status !== "active")) return false;
      if (filter === "archived" && r.status === "active") return false;
      if (filter === "all" && r.status !== "active") return false;
      if (!q) return true;
      return (
        r.itemName.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter]);

  function startEdit(row: CatalogRow) {
    setEditing(row.variantId);
    setPrice(row.salePrice);
    setCost(row.purchaseCost ?? "");
    setReorder(row.reorderLevel.replace(/\.?0+$/, "") || "0");
    setBarcode(row.barcode ?? "");
    setError(null);
    setConfirmArchive(null);
  }

  async function save(variantId: string) {
    setBusy(variantId);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        salePrice: price.trim(),
        reorderLevel: reorder.trim() || "0",
        barcode: barcode.trim() || null,
      };
      if (canCost) body.purchaseCost = cost.trim() || "0";
      await apiRequest(`/api/v1/catalog/variants/${variantId}`, { method: "PATCH", tenantSlug: slug, body });
      setEditing(null);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function archive(row: CatalogRow) {
    setBusy(row.variantId);
    setError(null);
    try {
      await apiRequest(`/api/v1/catalog/items/${row.itemId}/archive`, { method: "POST", tenantSlug: slug, body: {} });
      setConfirmArchive(null);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {/* Search & filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, SKU, category, barcode…"
            className="field field-sm pl-9"
            aria-label="Filter catalogue"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Item filters">
          {(
            [
              ["all", "Active"],
              ["product", "Products"],
              ["service", "Services"],
              ["archived", "Archived"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              onClick={() => setFilter(key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === key
                  ? "bg-[var(--primary)] text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-ink-soft hover:border-[var(--border-strong)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="alert alert-error mx-5 mb-3 mt-4" role="alert">{error}</div> : null}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Type</th>
              <th className="text-right">Selling price</th>
              {showStock ? <th className="text-right">Sellable stock</th> : null}
              {canCost ? <th className="text-right">Cost</th> : null}
              <th>Tax class</th>
              <th className="no-print">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={showStock && canCost ? 7 : showStock || canCost ? 6 : 5} className="py-8 text-center text-sm text-ink-faint">
                  No items match your current filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const isEditing = editing === row.variantId;
                const archived = row.status !== "active";
                return (
                  <tr key={row.variantId} className={archived ? "opacity-60" : ""}>
                    <td>
                      <span className="font-medium text-ink">
                        {row.itemName}
                        {row.variantName && row.variantName !== "Default" ? ` — ${row.variantName}` : ""}
                      </span>
                      <span className="mt-0.5 block text-[0.7rem] text-ink-faint">
                        {row.sku} · {row.unitCode}
                        {row.barcode ? ` · ${row.barcode}` : ""}
                      </span>
                      {archived ? <span className="mt-1 inline-block"><Chip tone="grey">Archived</Chip></span> : null}
                    </td>
                    <td className="text-[0.78rem] text-ink-soft">
                      {row.type === "service" ? "Service" : row.trackStock ? "Product · stock" : "Product · no stock"}
                      <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{row.category}</span>
                    </td>
                    <td className="num text-right">
                      {isEditing ? (
                        <input className="field field-sm mono w-24 text-right" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Selling price" />
                      ) : (
                        formatMoney(row.salePrice, currency)
                      )}
                      {canCost && isEditing && canWrite ? (
                        <input className="field field-sm mono mt-1.5 w-24 text-right" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} aria-label="Cost price" placeholder="Cost" />
                      ) : null}
                    </td>
                    {showStock ? (
                      <td className="num text-right">
                        {row.trackStock ? (
                          <>
                            {row.available !== null ? formatQty(row.available) : "0"} {row.unitCode}
                            <span className="mt-0.5 block text-[0.7rem] text-ink-faint">on hand {row.onHand !== null ? formatQty(row.onHand) : "0"}</span>
                          </>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    ) : null}
                    {canCost ? (
                      <td className="num text-right">
                        {row.purchaseCost !== null ? formatMoney(row.purchaseCost, currency) : "—"}
                        {isEditing && canWrite ? (
                          <input className="field field-sm mono mt-1.5 w-24 text-right" inputMode="decimal" value={reorder} onChange={(e) => setReorder(e.target.value)} aria-label="Reorder level" placeholder="Reorder" />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="text-[0.78rem] text-ink-soft">{row.taxName}</td>
                    <td className="no-print whitespace-nowrap">
                      {canWrite && !archived ? (
                        isEditing ? (
                          <span className="flex gap-1.5">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => save(row.variantId)} disabled={busy === row.variantId}>
                              {busy === row.variantId ? "Saving…" : "Save"}
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(null); setError(null); }} disabled={busy === row.variantId}>
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5">
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => startEdit(row)}>Edit</button>
                            {canArchive ? (
                              confirmArchive === row.variantId ? (
                                <button type="button" className="btn btn-danger btn-sm" onClick={() => archive(row)} disabled={busy === row.variantId}>
                                  {busy === row.variantId ? "Archiving…" : "Confirm"}
                                </button>
                              ) : (
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmArchive(row.variantId)}>Archive</button>
                              )
                            ) : null}
                          </span>
                        )
                      ) : (
                        <span className="text-[0.72rem] text-ink-faint">{archived ? "History retained" : "Read only"}</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

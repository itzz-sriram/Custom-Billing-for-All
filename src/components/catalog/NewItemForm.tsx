"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { UNITS } from "@/lib/units";
import { Icon } from "@/components/icons";

type TaxClass = { id: string; name: string; kind: string; rate: string };

function suggestSku(name: string): string {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 14);
  if (!base) return "";
  const suffix = Math.floor(100 + Math.random() * 900);
  return `${base}-${suffix}`;
}

export default function NewItemForm({
  slug,
  taxClasses,
  canCost,
  canOpening,
  branchName,
}: {
  slug: string;
  taxClasses: TaxClass[];
  canCost: boolean;
  canOpening: boolean;
  branchName: string;
}) {
  const router = useRouter();
  const defaultTax = taxClasses.find((t) => t.kind === "gst" && t.rate === "5") ?? taxClasses[0];
  const [mode, setMode] = useState<"quick" | "advanced">("quick");
  const [type, setType] = useState<"product" | "service">("product");
  const [name, setName] = useState("");
  const [categoryName, setCategoryName] = useState("General");
  const [unitCode, setUnitCode] = useState("PCS");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [taxClassId, setTaxClassId] = useState(defaultTax?.id ?? "");
  const [trackStock, setTrackStock] = useState(true);
  const [reorderLevel, setReorderLevel] = useState("");
  const [openingQty, setOpeningQty] = useState("");
  const [openingCost, setOpeningCost] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveTrack = type === "product" && trackStock;
  const fractional = UNITS.find((u) => u.code === unitCode)?.fractional ?? false;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError("Please enter an item name.");
      return;
    }
    const finalSku = sku.trim().toUpperCase() || suggestSku(name.trim());
    if (!finalSku) {
      setError("Please enter a SKU.");
      return;
    }
    setBusy(true);
    try {
      await apiRequest("/api/v1/catalog/items", {
        method: "POST",
        tenantSlug: slug,
        body: {
          type,
          name: name.trim(),
          categoryName: categoryName.trim() || "General",
          unitCode,
          sku: finalSku,
          barcode: barcode.trim() || null,
          salePrice: salePrice.trim(),
          purchaseCost: canCost && purchaseCost.trim() ? purchaseCost.trim() : undefined,
          taxClassId,
          trackStock: effectiveTrack,
          description: description.trim() || null,
          reorderLevel: effectiveTrack && reorderLevel.trim() ? reorderLevel.trim() : "0",
          openingStockQty: effectiveTrack && canOpening && openingQty.trim() ? openingQty.trim() : null,
          openingStockCost: effectiveTrack && canOpening && openingCost.trim() ? openingCost.trim() : null,
        },
      });
      router.push(`/app/${slug}/catalog`);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]" noValidate>
      <div className="space-y-5">
        {/* Quick vs Advanced mode bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface)] p-3">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Creation mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "quick"}
              onClick={() => setMode("quick")}
              className={`rounded-full px-3.5 py-1.5 text-[0.78rem] font-semibold transition ${
                mode === "quick" ? "bg-[var(--ub-accent)] text-white" : "text-ink-soft hover:bg-[var(--ub-surface-hover)]"
              }`}
            >
              Quick add
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "advanced"}
              onClick={() => setMode("advanced")}
              className={`rounded-full px-3.5 py-1.5 text-[0.78rem] font-semibold transition ${
                mode === "advanced" ? "bg-[var(--ub-accent)] text-white" : "text-ink-soft hover:bg-[var(--ub-surface-hover)]"
              }`}
            >
              Advanced setup
            </button>
          </div>
          <p className="text-[0.72rem] text-ink-faint">
            {mode === "quick"
              ? "Fast 5-field setup — SKU is auto-generated if left blank."
              : "Full control over SKU, barcode, cost and opening stock."}
          </p>
        </div>

        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Basic details</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["product", "service"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setType(option)}
                aria-pressed={type === option}
                className={`rounded-full px-4 py-1.5 text-[0.82rem] font-semibold transition ${
                  type === option
                    ? "bg-[var(--ub-accent)] text-white"
                    : "border border-[var(--ub-line)] bg-[var(--ub-surface)] text-ink-soft hover:border-[var(--ub-line-strong)]"
                }`}
              >
                {option === "product" ? "Product (goods)" : "Service"}
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="item-name">Item name *</label>
              <input
                id="item-name"
                className="field"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === "product" ? "e.g. Sona Masoori Rice 1 kg" : "e.g. Monthly Maintenance"}
                maxLength={120}
                autoFocus
              />
            </div>
            <div>
              <label className="label" htmlFor="item-price">Selling price *</label>
              <input id="item-price" className="field mono" required inputMode="decimal" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <label className="label" htmlFor="item-tax">Tax class</label>
              <select id="item-tax" className="field" value={taxClassId} onChange={(e) => setTaxClassId(e.target.value)}>
                {taxClasses.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="item-category">Category</label>
              <input id="item-category" className="field" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="General" maxLength={60} />
              <p className="hint mt-1.5">Used to filter products in Counter billing.</p>
            </div>
            <div>
              <label className="label" htmlFor="item-unit">Selling unit</label>
              <select id="item-unit" className="field" value={unitCode} onChange={(e) => setUnitCode(e.target.value)}>
                {UNITS.map((u) => (
                  <option key={u.code} value={u.code}>{u.name} ({u.code}){u.fractional ? " · decimals allowed" : ""}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {mode === "advanced" ? (
          <>
            <section className="card p-5">
              <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Identifiers &amp; cost</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="label" htmlFor="item-sku">SKU</label>
                    <button
                      type="button"
                      onClick={() => setSku(suggestSku(name || "ITEM"))}
                      className="text-[0.68rem] font-semibold text-[var(--ub-accent)] hover:underline"
                    >
                      Auto-generate
                    </button>
                  </div>
                  <input id="item-sku" className="field mono uppercase" value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="Auto-generated if blank" maxLength={39} />
                </div>
                <div>
                  <label className="label" htmlFor="item-barcode">Barcode (optional)</label>
                  <input id="item-barcode" className="field mono" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN / UPC digits" maxLength={48} />
                </div>
                {canCost ? (
                  <div>
                    <label className="label" htmlFor="item-cost">Purchase cost (optional)</label>
                    <input id="item-cost" className="field mono" inputMode="decimal" value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} placeholder="0.00" />
                  </div>
                ) : null}
              </div>
              <p className="hint mt-2">
                {canCost
                  ? "Purchase cost is hidden from cashiers and used only for stock valuation and margin estimates."
                  : "Purchase cost can only be set by staff with cost access."}
              </p>
            </section>

            {type === "product" ? (
              <section className="card p-5">
                <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Stock tracking</h2>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm text-ink-soft">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--ub-accent)]" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} />
                  <span>
                    Track stock for this product
                    <span className="mt-0.5 block text-[0.74rem] leading-snug text-ink-faint">Every sale, return and adjustment records an immutable movement.</span>
                  </span>
                </label>
                {effectiveTrack ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="item-reorder">Low-stock reorder level</label>
                      <input id="item-reorder" className="field mono" inputMode="decimal" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} placeholder="0" />
                    </div>
                    {canOpening ? (
                      <>
                        <div>
                          <label className="label" htmlFor="item-open-qty">Opening stock ({unitCode})</label>
                          <input id="item-open-qty" className="field mono" inputMode="decimal" value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} placeholder={fractional ? "e.g. 12.5" : "e.g. 12"} />
                        </div>
                        <div>
                          <label className="label" htmlFor="item-open-cost">Opening cost per {unitCode}</label>
                          <input id="item-open-cost" className="field mono" inputMode="decimal" value={openingCost} onChange={(e) => setOpeningCost(e.target.value)} placeholder={canCost ? "defaults to cost price" : "cost rights needed"} />
                        </div>
                        <p className="hint sm:col-span-2">
                          Opening stock for {branchName} posts Dr Inventory / Cr Opening balance equity in the open period.
                        </p>
                      </>
                    ) : (
                      <p className="hint sm:col-span-2">Opening stock requires inventory adjustment permission.</p>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}

            <section className="card p-5">
              <label className="label" htmlFor="item-desc">Internal notes (optional)</label>
              <textarea id="item-desc" className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder="Not printed on invoices." />
            </section>
          </>
        ) : null}

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-6" disabled={busy}>
            {busy ? "Creating item…" : mode === "quick" ? "Save item" : "Create item"}
          </button>
          {mode === "quick" ? (
            <button type="button" onClick={() => setMode("advanced")} className="btn btn-ghost btn-sm">
              <Icon name="sliders" className="h-3.5 w-3.5" /> Add barcode, cost or opening stock
            </button>
          ) : null}
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">What happens on save</p>
          <ul className="mt-3 space-y-2 text-[0.82rem] leading-relaxed text-ink-soft">
            <li>• Creates the {type} and its default sellable SKU.</li>
            <li>• Applies unit rule: {fractional ? `${unitCode} allows decimals.` : `${unitCode} allows whole numbers only.`}</li>
            <li>• {effectiveTrack ? "Starts stock tracking immediately in this branch." : "No stock is deducted when billed."}</li>
            <li>• Ready to sell right away on Counter billing and Invoices.</li>
          </ul>
        </div>
        <div className="card p-5 text-[0.78rem] leading-relaxed text-ink-soft">
          <p className="font-semibold text-ink">Current limitations</p>
          <p className="mt-1">Multi-variant matrices (size/colour), batch numbers and serial tracking are deferred in this release.</p>
        </div>
      </aside>
    </form>
  );
}

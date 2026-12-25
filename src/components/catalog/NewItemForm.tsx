"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { UNITS } from "@/lib/units";
import { Icon } from "@/components/icons";

type TaxClass = { id: string; name: string; kind: string; rate: string };

function generateSku(name: string): string {
  const prefix = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 12);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix || "ITEM"}-${rand}`;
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
    if (!name.trim()) {
      setError("Please enter a product or service name.");
      return;
    }
    if (!salePrice.trim()) {
      setError("Please enter a selling price.");
      return;
    }
    const finalSku = sku.trim() ? sku.trim().toUpperCase() : generateSku(name);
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
        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setMode("quick")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                mode === "quick" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint hover:text-ink"
              }`}
            >
              Quick creation
            </button>
            <button
              type="button"
              onClick={() => setMode("advanced")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                mode === "advanced" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint hover:text-ink"
              }`}
            >
              Advanced options
            </button>
          </div>
          <span className="px-2 text-xs text-ink-faint">
            {mode === "quick" ? "Only essential fields · SKU auto-generated if blank" : "Includes barcode, cost, opening stock & reorder level"}
          </span>
        </div>

        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">What are you selling?</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["product", "service"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setType(option)}
                aria-pressed={type === option}
                className={`rounded-full px-4 py-1.5 text-[0.82rem] font-semibold transition ${
                  type === option
                    ? "bg-[var(--primary)] text-white"
                    : "border border-[var(--border)] bg-[var(--surface)] text-ink-soft hover:border-[var(--border-strong)]"
                }`}
              >
                {option === "product" ? "Product (goods)" : "Service"}
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="item-name">
                {type === "service" ? "Service name *" : "Product name *"}
              </label>
              <input
                id="item-name"
                className="field"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === "service" ? "e.g. AC Repair Visit" : "e.g. Sona Masoori Rice"}
                maxLength={120}
              />
            </div>
            <div>
              <label className="label" htmlFor="item-category">Category</label>
              <input id="item-category" className="field" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="General" maxLength={60} />
            </div>
            <div>
              <label className="label" htmlFor="item-unit">Selling unit</label>
              <select id="item-unit" className="field" value={unitCode} onChange={(e) => setUnitCode(e.target.value)}>
                {UNITS.map((u) => (
                  <option key={u.code} value={u.code}>{u.name} ({u.code}){u.fractional ? " · decimals" : ""}</option>
                ))}
              </select>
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
          </div>
        </section>

        {mode === "advanced" ? (
          <>
            <section className="card p-5">
              <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Identifiers &amp; cost</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="label" htmlFor="item-sku">SKU (optional)</label>
                    <button
                      type="button"
                      onClick={() => setSku(generateSku(name))}
                      className="text-[0.7rem] font-semibold text-[var(--primary)] hover:underline"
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
                <div className={canCost ? "" : "sm:col-span-2"}>
                  <label className="label" htmlFor="item-desc">Internal notes (optional)</label>
                  <input id="item-desc" className="field" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder="Not printed on invoices" />
                </div>
              </div>
            </section>

            {type === "product" ? (
              <section className="card p-5">
                <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Stock tracking</h2>
                <label className="mt-3 flex items-start gap-2.5 text-sm text-ink-soft">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--primary)]" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} />
                  <span>
                    Track stock for this product
                    <span className="mt-0.5 block text-[0.74rem] leading-snug text-ink-faint">Every sale, return and adjustment becomes an immutable stock movement.</span>
                  </span>
                </label>
                {effectiveTrack ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <div>
                      <label className="label" htmlFor="item-reorder">Reorder level</label>
                      <input id="item-reorder" className="field mono" inputMode="decimal" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} placeholder="0" />
                    </div>
                    {canOpening ? (
                      <>
                        <div>
                          <label className="label" htmlFor="item-open-qty">Opening stock ({unitCode})</label>
                          <input id="item-open-qty" className="field mono" inputMode="decimal" value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} placeholder={fractional ? "e.g. 12.5" : "e.g. 12"} />
                        </div>
                        <div>
                          <label className="label" htmlFor="item-open-cost">Opening cost / {unitCode}</label>
                          <input id="item-open-cost" className="field mono" inputMode="decimal" value={openingCost} onChange={(e) => setOpeningCost(e.target.value)} placeholder="0.00" />
                        </div>
                        <p className="hint sm:col-span-3">
                          Opening stock for {branchName} posts immediately to the inventory ledger in the current open fiscal period.
                        </p>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-6" disabled={busy}>
            <Icon name="check" className="h-4 w-4" />
            {busy ? "Creating item…" : `Create ${type}`}
          </button>
          <button type="button" onClick={() => router.back()} className="btn btn-outline">
            Cancel
          </button>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Summary</p>
          <ul className="mt-3 space-y-2 text-[0.82rem] leading-relaxed text-ink-soft">
            <li>• Mode: <strong>{mode === "quick" ? "Quick creation" : "Advanced"}</strong></li>
            <li>• Unit: {fractional ? `${unitCode} (decimals allowed)` : `${unitCode} (whole numbers only)`}</li>
            <li>• SKU: {sku.trim() ? sku.trim().toUpperCase() : "Auto-generated on save"}</li>
            <li>• Stock: {effectiveTrack ? "Tracked via immutable ledger" : "Not tracked"}</li>
          </ul>
        </div>
      </aside>
    </form>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { UNITS } from "@/lib/units";

type TaxClass = { id: string; name: string; kind: string; rate: string };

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
          sku: sku.trim(),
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
        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">What are you selling?</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["product", "service"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setType(option)}
                aria-pressed={type === option}
                className={`rounded-full px-4 py-1.5 text-[0.82rem] font-semibold transition ${type === option ? "bg-[var(--color-forest)] text-white" : "border border-[var(--color-line)] bg-white text-ink-soft hover:border-[#c9c0af]"}`}
              >
                {option === "product" ? "Product (goods)" : "Service"}
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="item-name">Item name</label>
              <input id="item-name" className="field" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sona Masoori Rice" maxLength={120} />
            </div>
            <div>
              <label className="label" htmlFor="item-category">Category</label>
              <input id="item-category" className="field" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="General" maxLength={60} />
              <p className="hint mt-1.5">New category names are created automatically; the POS groups tiles by category.</p>
            </div>
            <div>
              <label className="label" htmlFor="item-unit">Selling unit</label>
              <select id="item-unit" className="field" value={unitCode} onChange={(e) => setUnitCode(e.target.value)}>
                {UNITS.map((u) => (
                  <option key={u.code} value={u.code}>{u.name} ({u.code}){u.fractional ? " · decimals allowed" : ""}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="item-sku">SKU</label>
              <input id="item-sku" className="field mono uppercase" required value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="e.g. RICE-SM-1" maxLength={39} />
              <p className="hint mt-1.5">Unique across this business. A–Z, 0–9, . _ - /</p>
            </div>
            <div>
              <label className="label" htmlFor="item-barcode">Barcode (optional)</label>
              <input id="item-barcode" className="field mono" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN / UPC digits" maxLength={48} />
            </div>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Price &amp; tax</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="item-price">Selling price</label>
              <input id="item-price" className="field mono" required inputMode="decimal" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} placeholder="0.00" />
            </div>
            {canCost ? (
              <div>
                <label className="label" htmlFor="item-cost">Cost price (optional)</label>
                <input id="item-cost" className="field mono" inputMode="decimal" value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} placeholder="0.00" />
              </div>
            ) : null}
            <div>
              <label className="label" htmlFor="item-tax">Tax class</label>
              <select id="item-tax" className="field" value={taxClassId} onChange={(e) => setTaxClassId(e.target.value)}>
                {taxClasses.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="hint mt-2">
            The tax class decides the GST rate and HSN/SAC. Whether tax is added on top or included in the price is a
            business setting (Settings → Business profile). {canCost ? "" : "Cost price can be set by a user with cost rights."}
          </p>
        </section>

        {type === "product" ? (
          <section className="card p-5">
            <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Stock</h2>
            <label className="mt-3 flex items-start gap-2.5 text-sm text-ink-soft">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-forest)]" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} />
              <span>
                Track stock for this item
                <span className="mt-0.5 block text-[0.74rem] leading-snug text-ink-faint">Every sale, return and adjustment becomes an immutable stock movement. Services never track stock.</span>
              </span>
            </label>
            {effectiveTrack ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
                      <label className="label" htmlFor="item-open-cost">Opening cost per {unitCode}</label>
                      <input id="item-open-cost" className="field mono" inputMode="decimal" value={openingCost} onChange={(e) => setOpeningCost(e.target.value)} placeholder={canCost ? "defaults to cost price" : "cost rights needed"} />
                    </div>
                    <p className="hint sm:col-span-2">
                      Opening stock for {branchName} posts Dr Inventory / Cr Opening balance equity at this cost in the
                      server&apos;s current open period, and records an opening movement. Leave both blank to enter stock
                      later through Inventory → Adjustments.
                    </p>
                  </>
                ) : (
                  <p className="hint sm:col-span-2">Opening stock needs inventory.adjust; you can add stock later from Inventory if you have that permission.</p>
                )}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="card p-5">
          <label className="label" htmlFor="item-desc">Internal description (optional)</label>
          <textarea id="item-desc" className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder="Not printed on invoices unless you add it later." />
        </section>

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-5" disabled={busy}>
            {busy ? "Creating item…" : "Create item"}
          </button>
          <span className="hint">SKU and barcode uniqueness, unit rules, opening stock postings and ledger entries are all checked or created by the server in one transaction.</span>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">What happens on save</p>
          <ul className="mt-3 space-y-2 text-[0.82rem] leading-relaxed text-ink-soft">
            <li>• An item and its default variant (SKU) are created.</li>
            <li>• Unit precision is applied: {fractional ? `${unitCode} allows fractional quantities up to 6 decimals.` : `${unitCode} allows whole quantities only.`}</li>
            <li>• If you entered opening stock, a stock movement and a balanced journal are posted now; otherwise stock starts at zero.</li>
            <li>• The item appears on the counter immediately for users whose modules include stock.</li>
          </ul>
        </div>
        <div className="card p-5 text-[0.8rem] leading-relaxed text-ink-soft">
          <p className="font-semibold text-ink">Variant support</p>
          <p className="mt-1">Create the item with a default SKU; size/colour or other variants are deliberately limited in this release. Each item currently sells in the single unit you choose here.</p>
        </div>
      </aside>
    </form>
  );
}

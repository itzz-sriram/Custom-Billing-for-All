"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, createIdempotencyGuard, errorMessage } from "@/lib/client";
import { formatMoney } from "@/lib/money";

type Option = { id: string; label: string; unit: string; sku: string };

export default function AdjustmentForm({
  slug,
  variants,
  canCost,
  canAdjust,
  currency,
}: {
  slug: string;
  variants: Option[];
  canCost: boolean;
  canAdjust: boolean;
  currency: string;
}) {
  const router = useRouter();
  const [guard] = useState(createIdempotencyGuard);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const selected = variants.find((v) => v.id === variantId);

  if (!canAdjust || variants.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-ink-faint">
        {variants.length === 0
          ? "Add a stock-tracked product to the catalogue before adjusting stock."
          : "Stock adjustments need inventory.adjust. Ask the owner or inventory staff to record one."}
      </p>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        setDone(null);
        setBusy(true);
        const payload = {
          variantId,
          direction,
          quantity: quantity.trim(),
          reason: reason.trim(),
          unitCost: direction === "in" && unitCost.trim() ? unitCost.trim() : null,
        };
        try {
          const res = await apiRequest<{ value: string; quantityAfter: string; direction: string }>("/api/v1/inventory/adjustments", {
            method: "POST",
            tenantSlug: slug,
            body: payload,
            idempotencyKey: guard(JSON.stringify(payload)),
          });
          setDone(`Adjustment posted: stock ${res.quantityAfter} ${selected?.unit ?? ""}. Inventory value ${res.direction === "in" ? "increased" : "reduced"} by ${formatMoney(res.value, currency)}.`);
          setQuantity("");
          setReason("");
          setUnitCost("");
          router.refresh();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label className="label" htmlFor="adj-variant">Item</label>
        <select id="adj-variant" className="field" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>{v.label} · {v.sku} ({v.unit})</option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="adj-direction">Movement</label>
          <select id="adj-direction" className="field" value={direction} onChange={(e) => setDirection(e.target.value as "in" | "out")}>
            <option value="out">Out — damage, wastage, loss</option>
            <option value="in">In — extra stock / recount up</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="adj-qty">Quantity {selected ? `(${selected.unit})` : ""}</label>
          <input id="adj-qty" className="field mono" inputMode="decimal" required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 1 or 0.5" />
        </div>
      </div>
      {direction === "in" && canCost ? (
        <div>
          <label className="label" htmlFor="adj-cost">Unit cost (optional)</label>
          <input id="adj-cost" className="field mono" inputMode="decimal" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} placeholder="Leave blank to use the current average cost" />
        </div>
      ) : null}
      <div>
        <label className="label" htmlFor="adj-reason">Reason</label>
        <input id="adj-reason" className="field" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged bags during handling" maxLength={200} />
      </div>
      <p className="hint">
        Every adjustment appends an immutable stock movement and posts Dr/Cr inventory against stock write-offs at the
        locked average cost. Stock cannot go negative, and the period must be open.
      </p>
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok">{done}</div> : null}
      <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? "Posting adjustment…" : "Post stock adjustment"}</button>
    </form>
  );
}

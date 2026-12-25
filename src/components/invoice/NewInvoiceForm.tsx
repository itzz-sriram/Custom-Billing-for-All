"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { D, formatMoney } from "@/lib/money";
import { formatQty } from "@/lib/money";

export type DraftCustomer = { id: string; name: string; gstin: string | null; stateCode: string | null; creditLimit: string; creditDays: number };
export type DraftVariant = { id: string; name: string; sku: string; unitCode: string; price: string; taxName: string; taxRate: string; taxKind: string; trackStock: boolean; type: string };

type Line = { key: string; variantId: string; quantity: string };

export default function NewInvoiceForm({
  slug,
  customers,
  variants,
  defaultDate,
  sellerState,
  pricesIncludeTax,
  defaultNotes = "",
}: {
  slug: string;
  customers: DraftCustomer[];
  variants: DraftVariant[];
  defaultDate: string;
  sellerState: string;
  pricesIncludeTax: boolean;
  defaultNotes?: string;
}) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [invoiceDate, setInvoiceDate] = useState(defaultDate);
  const [lines, setLines] = useState<Line[]>([]);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [qty, setQty] = useState("1");
  const [discountKind, setDiscountKind] = useState<"none" | "percent" | "amount">("none");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [notes, setNotes] = useState(defaultNotes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const customer = customers.find((c) => c.id === customerId);
  const byId = new Map(variants.map((v) => [v.id, v]));
  const estimate = lines.reduce((acc, line) => {
    const variant = byId.get(line.variantId);
    if (!variant || !/^\d+(\.\d{1,6})?$/.test(line.quantity)) return acc;
    return acc.plus(D(line.quantity).times(variant.price));
  }, D(0));

  function addLine() {
    setNotice(null);
    if (!variantId) return;
    if (!/^\d+(\.\d{1,6})?$/.test(qty.trim()) || D(qty).lte(0)) {
      setError("Quantity must be a number greater than zero.");
      return;
    }
    setError(null);
    setLines((prev) => [...prev, { key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, variantId, quantity: qty.trim() }]);
    setQty("1");
  }

  async function saveDraft(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!customerId) {
      setError("Choose a customer. Draft invoices are issued to a named customer, not walk-in.");
      return;
    }
    if (lines.length === 0) {
      setError("Add at least one line before saving the draft.");
      return;
    }
    for (const line of lines) {
      if (!/^\d+(\.\d{1,6})?$/.test(line.quantity) || D(line.quantity).lte(0)) {
        setError("Every line needs a quantity greater than zero.");
        return;
      }
    }
    setBusy(true);
    try {
      const discount =
        discountKind !== "none" && discountValue.trim() !== ""
          ? { kind: discountKind, value: discountValue.trim(), reason: discountReason.trim() || null }
          : null;
      const data = await apiRequest<{ invoiceId: string }>("/api/v1/invoices", {
        method: "POST",
        tenantSlug: slug,
        body: {
          customerId,
          invoiceDate,
          lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
          discount,
          notes: notes.trim() || null,
        },
      });
      router.push(`/app/${slug}/invoices/${data.invoiceId}`);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={saveDraft} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]" noValidate>
      <div className="space-y-5">
        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Bill to</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_180px]">
            <div>
              <label className="label" htmlFor="ni-customer">Customer</label>
              <select id="ni-customer" className="field" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                {customers.length === 0 ? <option value="">No customers yet</option> : null}
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.gstin ? ` · ${c.gstin}` : ""}</option>
                ))}
              </select>
              {customers.length === 0 ? (
                <p className="hint mt-1.5">Add a customer first — a draft invoice cannot be issued to a walk-in buyer.</p>
              ) : null}
            </div>
            <div>
              <label className="label" htmlFor="ni-date">Invoice date</label>
              <input id="ni-date" type="date" className="field" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} required />
            </div>
          </div>
          {customer ? (
            <p className="hint mt-3">
              {customer.gstin ? `GSTIN ${customer.gstin} · ` : "Unregistered / B2C buyer · "}
              Place of supply {customer.stateCode ?? sellerState} ({customer.stateCode && customer.stateCode !== sellerState ? "inter-state → IGST" : "same state → CGST + SGST"}).
              Credit limit {formatMoney(customer.creditLimit)} with {customer.creditDays} day terms.{" "}
              {pricesIncludeTax ? "Selling prices include GST." : "Selling prices exclude GST."}
            </p>
          ) : null}
        </section>

        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Lines</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_110px_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="ni-variant">Item</label>
              <select id="ni-variant" className="field" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}{v.type === "service" ? " (service)" : ""} · {v.sku} · {formatMoney(v.price)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ni-qty">Quantity</label>
              <input id="ni-qty" className="field mono" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <button type="button" className="btn btn-outline" onClick={addLine} disabled={variants.length === 0}>
              Add line
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Quantity</th>
                  <th className="text-right">Rate (before tax)</th>
                  <th className="text-right">Estimate</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-sm text-ink-faint">
                      No lines yet. Add items or services above. Nothing is saved until you choose “Save draft”.
                    </td>
                  </tr>
                ) : (
                  lines.map((line) => {
                    const variant = byId.get(line.variantId);
                    if (!variant) return null;
                    return (
                      <tr key={line.key}>
                        <td>
                          <span className="font-medium text-ink">{variant.name}</span>
                          <span className="mt-0.5 block text-[0.7rem] text-ink-faint">
                            {variant.sku} · {variant.unitCode} · {variant.taxName}
                            {variant.trackStock ? " · stock tracked" : ""}
                          </span>
                        </td>
                        <td className="num text-right">{formatQty(line.quantity)}</td>
                        <td className="num text-right">{formatMoney(variant.price)}</td>
                        <td className="num text-right font-medium">{formatMoney(D(line.quantity).times(variant.price))}</td>
                        <td className="text-right">
                          <button type="button" className="btn btn-ghost btn-sm px-2" onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))} aria-label="Remove line">
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="hint mt-2">
            Line values shown here are a pre-tax estimate. Tax, discounts and the final total are calculated by the
            server when the draft is saved, and re-checked when it is finalised.
          </p>
        </section>

        <section className="card p-5">
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Discount, notes &amp; terms</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="ni-dkind">Discount type</label>
              <select id="ni-dkind" className="field" value={discountKind} onChange={(e) => setDiscountKind(e.target.value as "none" | "percent" | "amount")}>
                <option value="none">No discount</option>
                <option value="percent">Percent of bill</option>
                <option value="amount">Fixed amount</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ni-dval">Value</label>
              <input id="ni-dval" className="field mono" inputMode="decimal" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} disabled={discountKind === "none"} placeholder={discountKind === "percent" ? "e.g. 5" : "e.g. 100.00"} />
            </div>
            <div>
              <label className="label" htmlFor="ni-dreason">Reason</label>
              <input id="ni-dreason" className="field" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} disabled={discountKind === "none"} placeholder="Required by the server for any discount" maxLength={200} />
            </div>
          </div>
          <div className="mt-4">
            <label className="label" htmlFor="ni-notes">Notes (printed on the invoice)</label>
            <textarea id="ni-notes" className="field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Optional: PO reference, delivery note or terms" />
          </div>
        </section>

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="alert alert-info">{notice}</div> : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-5" disabled={busy || customers.length === 0 || variants.length === 0}>
            {busy ? "Saving draft…" : "Save draft"}
          </button>
          <span className="hint">A draft is unnumbered and has no stock, tax or ledger effect. Finalise it from the invoice page.</span>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Draft summary</p>
          <dl className="mt-3 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-faint">Lines</dt><dd className="num font-medium">{lines.length}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-faint">Pre-tax estimate</dt><dd className="num font-medium">{formatMoney(estimate)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-faint">GST &amp; discounts</dt><dd className="text-ink-faint">calculated on the server</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-faint">Customer</dt><dd className="max-w-[160px] truncate text-right font-medium">{customer?.name ?? "—"}</dd></div>
          </dl>
        </div>
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">How finalisation works</p>
          <ul className="mt-3 space-y-2 text-[0.82rem] leading-relaxed text-ink-soft">
            <li>• The server recomputes prices, discount allocation and GST from the live catalogue.</li>
            <li>• If anything moved since the draft was saved, finalisation is refused with both totals (PRICE_CHANGED). Nothing is re-priced silently.</li>
            <li>• On finalise, the invoice gets its fiscal-year number, stock moves at the locked average cost, journals post, and the document becomes immutable.</li>
            <li>• Credit approval (sales.credit.approve) and the customer&apos;s credit limit apply to any unpaid balance.</li>
          </ul>
        </div>
      </aside>
    </form>
  );
}

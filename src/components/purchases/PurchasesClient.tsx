"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest, createIdempotencyGuard, errorMessage, newOperationId } from "@/lib/client";
import { D, formatMoney, formatQty } from "@/lib/money";
import { STATES } from "@/lib/india";
import { Chip, Notice, SectionTitle } from "@/components/ui";

export type PS = { id: string; name: string; gstin: string | null; stateCode: string | null };
export type PReceipt = { id: string; number: string; supplierName: string; receivedAt: string; subtotal: string; billId: string | null; billNumber: string | null };
export type PBill = {
  id: string; number: string; supplierName: string; supplierInvoiceNo: string; supplierInvoiceDate: string;
  dueDate: string | null; subtotal: string; taxTotal: string; grandTotal: string; paid: string;
};
export type PVariant = { id: string; label: string; sku: string; unit: string; lastCost: string | null };

type GrnLine = { key: string; variantId: string; quantity: string; unitCost: string };
type Tab = "grn" | "bills" | "suppliers";

export default function PurchasesClient({
  slug,
  currency,
  businessDate,
  suppliers,
  receipts,
  bills,
  variants,
  canWrite,
  canSuppliers,
}: {
  slug: string;
  currency: string;
  businessDate: string;
  suppliers: PS[];
  receipts: PReceipt[];
  bills: PBill[];
  variants: PVariant[];
  canWrite: boolean;
  canSuppliers: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("grn");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [guard] = useState(createIdempotencyGuard);

  // GRN
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [grnLines, setGrnLines] = useState<GrnLine[]>([{ key: newOperationId(), variantId: variants[0]?.id ?? "", quantity: "", unitCost: variants[0]?.lastCost ?? "" }]);
  const [grnNote, setGrnNote] = useState("");
  // bill
  const unbilled = receipts.filter((r) => !r.billId);
  const [receiptId, setReceiptId] = useState(unbilled[0]?.id ?? "");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [supplierInvoiceDate, setSupplierInvoiceDate] = useState(businessDate);
  const [dueDate, setDueDate] = useState("");
  // supplier
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supGstin, setSupGstin] = useState("");
  const [supState, setSupState] = useState("33");
  const [supDays, setSupDays] = useState("0");

  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, currency);
  const unbilledOptions = unbilled.length > 0 && receiptId === "" ? unbilled : unbilled;

  async function post<T>(path: string, body: unknown, successMessage: string, reset: () => void) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest<T>(path, { method: "POST", tenantSlug: slug, body, idempotencyKey: guard(JSON.stringify({ path, body })) });
      setDone(successMessage);
      reset();
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "grn", label: "Goods receipts" },
    { id: "bills", label: "Supplier bills" },
    { id: "suppliers", label: "Suppliers" },
  ];

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-1.5" role="tablist" aria-label="Purchase workflow">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setError(null); setDone(null); }}
            className={`rounded-full px-4 py-1.5 text-[0.8rem] font-semibold transition ${tab === t.id ? "bg-[var(--color-forest)] text-white" : "border border-[var(--color-line)] bg-white text-ink-soft hover:border-[#c9c0af]"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {error ? <div className="alert alert-error mb-4" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok mb-4">{done}</div> : null}

      {tab === "grn" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            <section>
              <SectionTitle title="Goods receipts" description="Stock is received and valued here; the supplier bill comes later. Goods received but not invoiced sits in a GRNI liability and never moves stock twice." />
              <div className="card overflow-hidden">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Receipt</th><th>Supplier</th><th>Date</th><th className="text-right">Cost value</th><th>Bill</th></tr>
                    </thead>
                    <tbody>
                      {receipts.length === 0 ? (
                        <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No goods receipts yet. Receive stock after a supplier delivery; nothing is posted to inventory before that.</td></tr>
                      ) : receipts.map((r) => (
                        <tr key={r.id}>
                          <td className="font-medium text-ink"><span className="mono">{r.number}</span></td>
                          <td className="text-ink-soft">{r.supplierName}</td>
                          <td className="whitespace-nowrap text-[0.78rem] text-ink-soft">{r.receivedAt ? new Date(r.receivedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"}</td>
                          <td className="num text-right">{fmt(r.subtotal)}</td>
                          <td>{r.billId ? <Link href={`#bill-${r.billId}`} className="link text-[0.78rem]" onClick={() => setTab("bills")}>{r.billNumber}</Link> : <Chip tone="amber">Awaiting bill</Chip>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>

          <aside className="card h-fit p-5 xl:sticky xl:top-24">
            {canWrite ? (
              suppliers.length === 0 ? (
                <Notice tone="info">Add a supplier first (Suppliers tab), then receive goods here.</Notice>
              ) : variants.length === 0 ? (
                <Notice tone="info">No stock-tracked products exist yet. Create one in the catalogue with stock tracking enabled.</Notice>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const lines = grnLines.map((l) => ({ variantId: l.variantId, quantity: l.quantity.trim(), unitCost: l.unitCost.trim() }));
                    if (lines.some((l) => !l.variantId || !/^\d+(\.\d{1,6})?$/.test(l.quantity) || D(l.quantity).lte(0) || !/^\d+(\.\d{1,2})?$/.test(l.unitCost))) {
                      setError("Every line needs an item, a quantity greater than zero and a unit cost with up to two decimals.");
                      return;
                    }
                    void post("/api/v1/purchases/receipts", { supplierId, lines, note: grnNote.trim() || null }, "Goods receipt posted: stock moved in at cost and Dr Inventory / Cr GRNI was journalled.", () => {
                      setGrnLines([{ key: newOperationId(), variantId: variants[0]?.id ?? "", quantity: "", unitCost: variants[0]?.lastCost ?? "" }]);
                      setGrnNote("");
                    });
                  }}
                >
                  <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">New goods receipt</p>
                  <div>
                    <label className="label" htmlFor="grn-supplier">Supplier</label>
                    <select id="grn-supplier" className="field" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                      {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.gstin ? ` · ${s.gstin}` : ""}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    {grnLines.map((line, index) => (
                      <div key={line.key} className="rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-2.5">
                        <select className="field field-sm" aria-label={`Line ${index + 1} item`} value={line.variantId}
                          onChange={(e) => setGrnLines((prev) => prev.map((l) => {
                            if (l.key !== line.key) return l;
                            const v = variants.find((x) => x.id === e.target.value);
                            return { ...l, variantId: e.target.value, unitCost: l.unitCost || (v?.lastCost ?? "") };
                          }))}>
                          {variants.map((v) => <option key={v.id} value={v.id}>{v.label} · {v.sku} ({v.unit})</option>)}
                        </select>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <input className="field field-sm mono" aria-label={`Line ${index + 1} quantity`} inputMode="decimal" placeholder="Qty" value={line.quantity}
                            onChange={(e) => setGrnLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: e.target.value } : l)))} />
                          <input className="field field-sm mono" aria-label={`Line ${index + 1} unit cost`} inputMode="decimal" placeholder="Unit cost" value={line.unitCost}
                            onChange={(e) => setGrnLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, unitCost: e.target.value } : l)))} />
                        </div>
                        {grnLines.length > 1 ? (
                          <button type="button" className="btn btn-ghost btn-sm mt-1.5 px-1 text-[var(--color-danger)]" onClick={() => setGrnLines((prev) => prev.filter((l) => l.key !== line.key))}>Remove line</button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGrnLines((prev) => [...prev, { key: newOperationId(), variantId: variants[0]?.id ?? "", quantity: "", unitCost: variants[0]?.lastCost ?? "" }])} disabled={grnLines.length >= 40}>
                    + Add line
                  </button>
                  <div>
                    <label className="label" htmlFor="grn-note">Note (optional)</label>
                    <input id="grn-note" className="field" value={grnNote} onChange={(e) => setGrnNote(e.target.value)} maxLength={300} placeholder="Delivery note, vehicle, batch comment" />
                  </div>
                  <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? "Posting receipt…" : "Post goods receipt"}</button>
                  <p className="hint">Weighted-average cost updates per line; a receipt can never be edited or deleted after posting. Stock value uses cost excluding tax.</p>
                </form>
              )
            ) : (
              <p className="text-sm leading-relaxed text-ink-faint">Your role can view purchases but not post receipts. suppliers.write or purchases.write is required to create one.</p>
            )}
          </aside>
        </div>
      ) : null}

      {tab === "bills" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section>
            <SectionTitle title="Supplier bills" description="A bill matches one goods receipt. Input GST is recorded only when the business and supplier are both GST-registered; reverse charge is not modelled." />
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Bill</th><th>Supplier / their invoice</th><th>Dates</th><th className="text-right">Total</th><th className="text-right">Balance</th></tr>
                  </thead>
                  <tbody>
                    {bills.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No supplier bills yet. Receive goods first, then record the supplier&apos;s invoice against that receipt.</td></tr>
                    ) : bills.map((b) => {
                      const bal = D(b.grandTotal).minus(b.paid);
                      return (
                        <tr key={b.id} id={`bill-${b.id}`}>
                          <td>
                            <span className="mono font-medium text-ink">{b.number}</span>
                            <span className="mt-0.5 block text-[0.7rem] text-ink-faint">Taxable {fmt(b.subtotal)} · GST {fmt(b.taxTotal)}</span>
                          </td>
                          <td className="text-ink-soft">
                            {b.supplierName}
                            <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{b.supplierInvoiceNo} · {b.supplierInvoiceDate}</span>
                          </td>
                          <td className="text-[0.76rem] text-ink-soft">Due {b.dueDate ?? "—"}</td>
                          <td className="num text-right font-medium">{fmt(b.grandTotal)}</td>
                          <td className="num text-right">{bal.lte("0.004") ? <Chip tone="green">Paid</Chip> : <><span className="font-medium">{fmt(bal)}</span><Link href={`/app/${slug}/payments?tab=supplier`} className="btn btn-ghost btn-sm mt-1 block px-0 text-[0.72rem]">Pay from Payments</Link></>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="mt-3 text-[0.74rem] leading-relaxed text-ink-faint">
              Posting a bill clears goods-received-not-invoiced, books input GST and raises the payable. Supplier payments are recorded in Payments → Supplier payment; each bill can be paid in parts, and the bill balance is computed from allocations.
            </p>
          </section>

          <aside className="card h-fit p-5 xl:sticky xl:top-24">
            {canWrite ? (
              unbilled.length === 0 ? (
                <Notice tone="info">No goods receipt is waiting for a bill. Every posted receipt already has its supplier bill.</Notice>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!receiptId) { setError("Choose the goods receipt this bill matches."); return; }
                    void post("/api/v1/purchases/bills", { receiptId, supplierInvoiceNo: supplierInvoiceNo.trim(), supplierInvoiceDate, dueDate: dueDate || null },
                      "Supplier bill posted: GRNI cleared, input tax booked and payable raised.", () => {
                        setSupplierInvoiceNo(""); setDueDate(""); setReceiptId("");
                      });
                  }}
                >
                  <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Record supplier bill</p>
                  <div>
                    <label className="label" htmlFor="bill-receipt">Goods receipt (unbilled)</label>
                    <select id="bill-receipt" className="field" value={receiptId} onChange={(e) => setReceiptId(e.target.value)}>
                      <option value="">Choose a receipt…</option>
                      {unbilledOptions.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.supplierName} · {fmt(r.subtotal)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="bill-no">Supplier&apos;s invoice number</label>
                    <input id="bill-no" className="field" required value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} placeholder="e.g. NWA/2451" maxLength={60} />
                    <p className="hint mt-1.5">Unique per supplier. A duplicate is rejected with the existing bill number.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label" htmlFor="bill-date">Invoice date</label>
                      <input id="bill-date" type="date" className="field" required value={supplierInvoiceDate} onChange={(e) => setSupplierInvoiceDate(e.target.value)} />
                    </div>
                    <div>
                      <label className="label" htmlFor="bill-due">Due date (optional)</label>
                      <input id="bill-due" type="date" className="field" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? "Posting bill…" : "Post supplier bill"}</button>
                  <p className="hint">The bill date must fall in an open period. A closed period blocks the posting.</p>
                </form>
              )
            ) : (
              <p className="text-sm leading-relaxed text-ink-faint">Your role can view bills but not post them. purchases.write is required.</p>
            )}
          </aside>
        </div>
      ) : null}

      {tab === "suppliers" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section>
            <SectionTitle title="Suppliers" description="Supplier records keep the payables identity. Their invoice numbers are unique per supplier, and GSTIN validation uses the same offline check as customers and business registrations." />
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Supplier</th><th>Tax identity</th><th>State</th></tr></thead>
                  <tbody>
                    {suppliers.length === 0 ? (
                      <tr><td colSpan={3} className="py-8 text-center text-sm text-ink-faint">No suppliers yet.</td></tr>
                    ) : suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="font-medium text-ink">{s.name}</td>
                        <td className="text-[0.78rem] text-ink-soft">{s.gstin ? <span className="mono">{s.gstin}</span> : "Unregistered / no GST"}</td>
                        <td className="text-[0.78rem] text-ink-soft">{s.stateCode ?? "Not recorded"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
          <aside className="card h-fit p-5">
            {canSuppliers ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void post("/api/v1/suppliers", { name: supName.trim(), phone: supPhone.trim() || null, gstin: supGstin.trim() || null, stateCode: supState || null, payableDays: Number.parseInt(supDays, 10) || 0 },
                    "Supplier added. You can now receive goods against them.", () => { setSupName(""); setSupPhone(""); setSupGstin(""); setSupDays("0"); });
                }}
              >
                <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">New supplier</p>
                <div>
                  <label className="label" htmlFor="sup-name">Supplier name</label>
                  <input id="sup-name" className="field" required value={supName} onChange={(e) => setSupName(e.target.value)} maxLength={100} placeholder="e.g. Nilgiri Wholesale Agencies" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="sup-state">State</label>
                    <select id="sup-state" className="field" value={supState} onChange={(e) => setSupState(e.target.value)}>
                      {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="sup-days">Payable days</label>
                    <input id="sup-days" className="field mono" inputMode="numeric" value={supDays} onChange={(e) => setSupDays(e.target.value)} placeholder="0" />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="sup-gstin">GSTIN (optional)</label>
                  <input id="sup-gstin" className="field mono uppercase" value={supGstin} onChange={(e) => setSupGstin(e.target.value.toUpperCase())} maxLength={15} placeholder="Leave blank if unregistered" />
                  <p className="hint mt-1.5">A bill from a supplier without a GSTIN records no input tax in this release; enter the tax-inclusive cost if needed.</p>
                </div>
                <div>
                  <label className="label" htmlFor="sup-phone">Phone (optional)</label>
                  <input id="sup-phone" className="field" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} maxLength={30} />
                </div>
                <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Add supplier"}</button>
              </form>
            ) : (
              <p className="text-sm leading-relaxed text-ink-faint">Adding suppliers needs suppliers.write.</p>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

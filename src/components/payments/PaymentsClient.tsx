"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, createIdempotencyGuard, errorMessage } from "@/lib/client";
import { D, formatMoney } from "@/lib/money";

export type Payable = { id: string; label: string; balance: string };

export default function PaymentsClient({
  slug,
  currency,
  invoices,
  bills,
  canRecord,
  canPay,
  initialTab,
}: {
  slug: string;
  currency: string;
  invoices: Payable[];
  bills: Payable[];
  canRecord: boolean;
  canPay: boolean;
  initialTab?: "receipts" | "supplier";
}) {
  const router = useRouter();
  const [guard] = useState(createIdempotencyGuard);
  const [tab, setTab] = useState<"receipts" | "supplier">(initialTab === "supplier" && canPay ? "supplier" : "receipts");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id ?? "");
  const [receiptAmount, setReceiptAmount] = useState(invoices[0]?.balance ?? "");
  const [receiptMethod, setReceiptMethod] = useState("cash");
  const [receiptRef, setReceiptRef] = useState("");

  const [billId, setBillId] = useState(bills[0]?.id ?? "");
  const [payAmount, setPayAmount] = useState(bills[0]?.balance ?? "");
  const [payMethod, setPayMethod] = useState("bank");
  const [payRef, setPayRef] = useState("");

  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, currency);

  async function submit(path: string, body: Record<string, unknown>, message: string, reset: () => void) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await apiRequest<{ amount: string; invoiceBalanceAfter?: string; billBalanceAfter?: string; paymentId: string }>(path, {
        method: "POST",
        tenantSlug: slug,
        body,
        idempotencyKey: guard(JSON.stringify(body)),
      });
      const after = res.invoiceBalanceAfter ?? res.billBalanceAfter ?? "0.00";
      setDone(`${message} Recorded ${fmt(res.amount)}. Remaining balance ${fmt(after)}.`);
      reset();
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Payment type">
        <button type="button" role="tab" aria-selected={tab === "receipts"} onClick={() => { setTab("receipts"); setError(null); setDone(null); }}
          className={`rounded-full px-4 py-1.5 text-[0.8rem] font-semibold transition ${tab === "receipts" ? "bg-[var(--color-forest)] text-white" : "border border-[var(--color-line)] bg-white text-ink-soft hover:border-[#c9c0af]"}`}>
          Customer receipt
        </button>
        <button type="button" role="tab" aria-selected={tab === "supplier"} onClick={() => { setTab("supplier"); setError(null); setDone(null); }}
          className={`rounded-full px-4 py-1.5 text-[0.8rem] font-semibold transition ${tab === "supplier" ? "bg-[var(--color-forest)] text-white" : "border border-[var(--color-line)] bg-white text-ink-soft hover:border-[#c9c0af]"}`}>
          Supplier payment
        </button>
      </div>

      <div className="card p-5">
        {error ? <div className="alert alert-error mb-4" role="alert">{error}</div> : null}
        {done ? <div className="alert alert-ok mb-4">{done}</div> : null}

        {tab === "receipts" ? (
          !canRecord ? (
            <p className="text-sm leading-relaxed text-ink-faint">Recording a customer receipt needs the payments.record permission. Cashiers, accountants, managers and owners have it by default.</p>
          ) : invoices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-sm text-ink-faint">
              No issued invoice in this branch has an outstanding balance. Nothing to collect here.
            </div>
          ) : (
            <form
              className="grid gap-4 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                void submit("/api/v1/payments", { type: "customer_receipt", invoiceId, amount: receiptAmount.trim(), method: receiptMethod, reference: receiptRef.trim() || null },
                  "Customer receipt recorded against the invoice.", () => { setReceiptRef(""); });
              }}
            >
              <div className="sm:col-span-2">
                <label className="label" htmlFor="pay-invoice">Invoice to collect against</label>
                <select id="pay-invoice" className="field" value={invoiceId} onChange={(e) => { const next = invoices.find((i) => i.id === e.target.value); setInvoiceId(e.target.value); setReceiptAmount(next?.balance ?? ""); }}>
                  {invoices.map((i) => <option key={i.id} value={i.id}>{i.label} · balance {fmt(i.balance)}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="pay-amount">Amount received</label>
                <input id="pay-amount" className="field mono" inputMode="decimal" required value={receiptAmount} onChange={(e) => setReceiptAmount(e.target.value)} />
                <p className="hint mt-1.5">Cannot exceed the invoice balance. Partial amounts are normal; the balance stays open.</p>
              </div>
              <div>
                <label className="label" htmlFor="pay-method">Method</label>
                <select id="pay-method" className="field" value={receiptMethod} onChange={(e) => setReceiptMethod(e.target.value)}>
                  <option value="cash">Cash (needs an open shift on this branch)</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="bank">Bank transfer</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="pay-ref">Reference (optional)</label>
                <input id="pay-ref" className="field" value={receiptRef} onChange={(e) => setReceiptRef(e.target.value)} maxLength={80} placeholder="UPI reference, card slip no., bank narration" />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Recording receipt…" : "Record receipt"}</button>
                <span className="hint">A receipt moves cash/bank against receivables. It is not revenue, and it is recorded as manually confirmed — no payment gateway is connected in this release.</span>
              </div>
            </form>
          )
        ) : !canPay ? (
          <p className="text-sm leading-relaxed text-ink-faint">Paying supplier bills needs purchases.pay (owner, manager, purchasing, purchases-enabled roles).</p>
        ) : bills.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-sm text-ink-faint">
            No supplier bill has an unpaid balance. Record supplier bills in Purchases first.
          </div>
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submit("/api/v1/payments", { type: "supplier_payment", billId, amount: payAmount.trim(), method: payMethod, reference: payRef.trim() || null },
                "Supplier payment recorded against the bill.", () => { setPayRef(""); });
            }}
          >
            <div className="sm:col-span-2">
              <label className="label" htmlFor="pay-bill">Supplier bill</label>
              <select id="pay-bill" className="field" value={billId} onChange={(e) => { const next = bills.find((b) => b.id === e.target.value); setBillId(e.target.value); setPayAmount(next?.balance ?? ""); }}>
                {bills.map((b) => <option key={b.id} value={b.id}>{b.label} · balance {fmt(b.balance)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sup-amount">Amount paid</label>
              <input id="sup-amount" className="field mono" inputMode="decimal" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              <p className="hint mt-1.5">Partial payments are allowed. The payable stays open until allocations cover the bill.</p>
            </div>
            <div>
              <label className="label" htmlFor="sup-method">Method</label>
              <select id="sup-method" className="field" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                <option value="bank">Bank transfer</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="cash">Cash (needs an open shift on this branch)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="sup-ref">Reference (optional)</label>
              <input id="sup-ref" className="field" value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={80} placeholder="NEFT/UTR, cheque no." />
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Recording payment…" : "Record supplier payment"}</button>
              <span className="hint">Posts Dr Accounts payable / Cr Cash or Bank. Supplier advances and debit notes are not implemented in this release.</span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

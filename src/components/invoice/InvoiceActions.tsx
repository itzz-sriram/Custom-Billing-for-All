"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiClientError, apiRequest, createIdempotencyGuard, errorMessage, newOperationId } from "@/lib/client";
import { formatMoney } from "@/lib/money";
import { Icon } from "@/components/icons";

/* ------------------------------------------------------------------ printing */

export function PrintControls({ tenantSlug, invoiceId, issued }: { tenantSlug: string; invoiceId: string; issued: boolean }) {
  const [thermal, setThermal] = useState(false);
  const [copyNo, setCopyNo] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyMode(nextThermal: boolean) {
    setThermal(nextThermal);
    const doc = document.getElementById("print-doc");
    if (doc) doc.classList.toggle("print-thermal", nextThermal);
    let style = document.getElementById("ub-print-page") as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = "ub-print-page";
      document.head.appendChild(style);
    }
    style.textContent = nextThermal ? "@page { size: 80mm auto; margin: 4mm; }" : "@page { size: A4; margin: 12mm; }";
  }

  async function print() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ copyNo: number }>(`/api/v1/invoices/${invoiceId}/print`, {
        method: "POST",
        tenantSlug,
        body: {},
      });
      setCopyNo(res.copyNo);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
    await new Promise((resolve) => setTimeout(resolve, 110));
    window.print();
  }

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-end gap-2">
        {copyNo > 1 ? <span className="chip chip-amber">Reprint logged · copy #{copyNo}</span> : null}
        <div className="inline-flex rounded-full border border-[var(--color-line)] bg-white p-0.5" role="group" aria-label="Paper format">
          <button type="button" onClick={() => applyMode(false)} className={`rounded-full px-3 py-1 text-[0.72rem] font-semibold ${!thermal ? "bg-[var(--color-forest)] text-white" : "text-ink-soft"}`} aria-pressed={!thermal}>
            A4
          </button>
          <button type="button" onClick={() => applyMode(true)} className={`rounded-full px-3 py-1 text-[0.72rem] font-semibold ${thermal ? "bg-[var(--color-forest)] text-white" : "text-ink-soft"}`} aria-pressed={thermal}>
            80 mm
          </button>
        </div>
        <button type="button" onClick={print} disabled={busy} className="btn btn-primary btn-sm">
          <Icon name="print" className="h-4 w-4" /> {busy ? "Preparing…" : issued ? (copyNo > 0 ? "Print again" : "Print / save PDF") : "Print draft"}
        </button>
        {error ? <span className="text-[0.7rem] text-[var(--color-danger)]">{error}</span> : null}
      </div>
      {issued && copyNo > 1 ? (
        <p className="hidden text-right text-[9px] font-semibold uppercase tracking-[0.14em] text-[#555] print:block">
          Duplicate copy · reprint #{copyNo}
        </p>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------- draft actions */

export function FinalizeDraftButton({ tenantSlug, invoiceId }: { tenantSlug: string; invoiceId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        className="btn btn-primary w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await apiRequest(`/api/v1/invoices/${invoiceId}/finalize`, {
              method: "POST",
              tenantSlug,
              body: {},
              idempotencyKey: newOperationId(),
            });
            router.refresh();
          } catch (e) {
            if (e instanceof ApiClientError && e.code === "PRICE_CHANGED" && e.details) {
              setError(
                `Catalogue prices or tax rules changed after this draft was prepared (draft ${String(e.details.previousTotal ?? "?")} → current ${String(e.details.currentTotal ?? "?")}). Discard this draft and prepare a new one; nothing was re-priced silently.`,
              );
            } else {
              setError(errorMessage(e));
            }
            setBusy(false);
          }
        }}
      >
        {busy ? "Finalising…" : "Finalise invoice"}
      </button>
      {error ? <div className="alert alert-error mt-3" role="alert">{error}</div> : null}
    </div>
  );
}

export function DiscardDraftButton({ tenantSlug, invoiceId }: { tenantSlug: string; invoiceId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!confirming) {
    return (
      <button type="button" className="btn btn-danger w-full" onClick={() => setConfirming(true)}>
        Discard draft…
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-[#e7c4bf] bg-[var(--color-danger-soft)] p-3 text-sm">
      <p className="text-ink">Discard this draft? It was never issued or numbered, so no history is removed.</p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await apiRequest(`/api/v1/invoices/${invoiceId}`, { method: "DELETE", tenantSlug });
              router.push(`/app/${tenantSlug}/invoices`);
              router.refresh();
            } catch (e) {
              setError(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          {busy ? "Discarding…" : "Yes, discard draft"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)} disabled={busy}>
          Keep it
        </button>
      </div>
      {error ? <p className="mt-2 text-[0.75rem] text-[var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------- receipt form */

export function RecordInvoicePaymentForm({
  tenantSlug,
  invoiceId,
  balance,
  currency,
}: {
  tenantSlug: string;
  invoiceId: string;
  balance: string;
  currency: string;
}) {
  const router = useRouter();
  const [guard] = useState(createIdempotencyGuard);
  const [amount, setAmount] = useState(balance);
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        setDone(null);
        const payload = { type: "customer_receipt", invoiceId, amount, method, reference: reference.trim() || null };
        try {
          const res = await apiRequest<{ paymentId: string; amount: string; invoiceBalanceAfter: string }>("/api/v1/payments", {
            method: "POST",
            tenantSlug,
            body: payload,
            idempotencyKey: guard(JSON.stringify(payload)),
          });
          setDone(`Receipt recorded for ${formatMoney(res.amount, currency)}. Invoice balance is now ${formatMoney(res.invoiceBalanceAfter, currency)}.`);
          setReference("");
          router.refresh();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="pay-amount">Amount</label>
          <input id="pay-amount" className="field mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pay-method">Method</label>
          <select id="pay-method" className="field" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank">Bank transfer</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="pay-ref">Reference (optional)</label>
          <input id="pay-ref" className="field" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI reference, cheque no., transfer note" maxLength={80} />
        </div>
      </div>
      <p className="hint">
        This records a <strong>manually confirmed</strong> receipt. Cash needs an open shift on this branch. No payment
        gateway is involved, so nothing here is marked gateway-verified.
      </p>
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok">{done}</div> : null}
      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy ? "Recording…" : "Record receipt"}
      </button>
    </form>
  );
}

/* --------------------------------------------------------------- return form */

export type ReturnableLine = { id: string; sku: string; itemName: string; unitCode: string; returnable: string; unitPrice: string };
type Disposition = "restock" | "quarantine" | "damaged" | "not_returned";

const DISPOSITION_LABELS: Record<Disposition, string> = {
  restock: "Restock as sellable",
  quarantine: "Quarantine (not sellable)",
  damaged: "Damaged / write off",
  not_returned: "Not returned by customer",
};

export function ReturnLinesForm({
  tenantSlug,
  invoiceId,
  lines,
  canRefund,
  currency,
}: {
  tenantSlug: string;
  invoiceId: string;
  lines: ReturnableLine[];
  canRefund: boolean;
  currency: string;
}) {
  const router = useRouter();
  const [guard] = useState(createIdempotencyGuard);
  const [state, setState] = useState<Record<string, { checked: boolean; qty: string; disposition: Disposition }>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, { checked: false, qty: l.returnable, disposition: "restock" as Disposition }])),
  );
  const [reason, setReason] = useState("");
  const [refundMethod, setRefundMethod] = useState<"none" | "cash" | "bank">("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const selected = lines.filter((l) => state[l.id]?.checked);

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        setDone(null);
        const chosen = lines
          .filter((l) => state[l.id]?.checked)
          .map((l) => ({ invoiceLineId: l.id, quantity: state[l.id].qty.trim(), disposition: state[l.id].disposition }));
        if (chosen.length === 0) {
          setError("Tick at least one line to return.");
          return;
        }
        for (const line of chosen) {
          if (!/^\d+(\.\d{1,6})?$/.test(line.quantity) || Number(line.quantity) <= 0) {
            setError("Return quantities must be numbers greater than zero.");
            return;
          }
        }
        if (reason.trim().length < 3) {
          setError("Add a short reason for the return.");
          return;
        }
        setBusy(true);
        const payload = { lines: chosen, reason: reason.trim(), refundMethod: canRefund ? refundMethod : "none" };
        try {
          const res = await apiRequest<{
            creditNoteNumber: string; grandTotal: string; refundAmount: string; appliedToInvoice: string;
            customerCreditRemaining: string; invoiceBalanceAfter: string;
          }>(`/api/v1/invoices/${invoiceId}/returns`, {
            method: "POST",
            tenantSlug,
            body: payload,
            idempotencyKey: guard(JSON.stringify(payload)),
          });
          setDone(
            `Credit note ${res.creditNoteNumber} issued for ${formatMoney(res.grandTotal, currency)}. ` +
              `Applied to this invoice: ${formatMoney(res.appliedToInvoice, currency)}; refunded: ${formatMoney(res.refundAmount, currency)}; ` +
              `invoice balance: ${formatMoney(res.invoiceBalanceAfter, currency)}; customer credit remains: ${formatMoney(res.customerCreditRemaining, currency)}.`,
          );
          setReason("");
          setState((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, checked: false, qty: lines.find((l) => l.id === k)?.returnable ?? v.qty }])));
          setRefundMethod("none");
          router.refresh();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-2">
        {lines.map((line) => {
          const current = state[line.id];
          return (
            <div key={line.id} className="rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-3">
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[var(--color-forest)]"
                  checked={current.checked}
                  onChange={(e) => setState((prev) => ({ ...prev, [line.id]: { ...prev[line.id], checked: e.target.checked } }))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink">{line.itemName}</span>
                  <span className="block text-[0.72rem] text-ink-faint">
                    {line.sku} · returnable {line.returnable} {line.unitCode}
                  </span>
                </span>
              </label>
              {current.checked ? (
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <div>
                    <label className="label" htmlFor={`ret-qty-${line.id}`}>Quantity</label>
                    <input
                      id={`ret-qty-${line.id}`}
                      className="field field-sm mono"
                      inputMode="decimal"
                      value={current.qty}
                      onChange={(e) => setState((prev) => ({ ...prev, [line.id]: { ...prev[line.id], qty: e.target.value } }))}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`ret-disp-${line.id}`}>Stock treatment</label>
                    <select
                      id={`ret-disp-${line.id}`}
                      className="field field-sm"
                      value={current.disposition}
                      onChange={(e) => setState((prev) => ({ ...prev, [line.id]: { ...prev[line.id], disposition: e.target.value as Disposition } }))}
                    >
                      {(Object.keys(DISPOSITION_LABELS) as Disposition[]).map((key) => (
                        <option key={key} value={key}>{DISPOSITION_LABELS[key]}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div>
        <label className="label" htmlFor="ret-reason">Reason</label>
        <input id="ret-reason" className="field" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Damaged packet returned by customer" />
      </div>

      <div>
        <label className="label" htmlFor="ret-refund">Money back</label>
        <select id="ret-refund" className="field" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as "none" | "cash" | "bank")} disabled={!canRefund}>
          <option value="none">Credit the customer account (no refund)</option>
          <option value="cash">Refund in cash from the drawer</option>
          <option value="bank">Refund by bank transfer / UPI</option>
        </select>
        <p className="hint mt-1.5">
          {canRefund
            ? "A credit note first offsets any unpaid balance on this invoice; only the remainder can be refunded. Walk-in bills have no customer account, so choose cash or bank. Cash refunds need an open shift."
            : "Your role cannot approve refunds. The return will issue a credit note and leave a customer credit; a manager or accountant can refund it."}
        </p>
      </div>

      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok">{done}</div> : null}
      <button type="submit" className="btn btn-primary w-full" disabled={busy || selected.length === 0}>
        {busy ? "Creating credit note…" : `Create credit note${selected.length ? ` for ${selected.length} line${selected.length === 1 ? "" : "s"}` : ""}`}
      </button>
      <p className="hint">
        Original price, tax and cost snapshots are used. Restocked goods come back at the original cost; a credit note
        is not money movement until a refund is recorded.
      </p>
    </form>
  );
}

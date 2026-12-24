"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { STATES } from "@/lib/india";

export default function CustomerCreateForm({ slug, canCredit }: { slug: string; canCredit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [address, setAddress] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [creditDays, setCreditDays] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" className="btn btn-primary w-full" onClick={() => { setOpen(true); setDone(null); }}>
        Add a customer
      </button>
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
        try {
          const res = await apiRequest<{ id: string; name: string }>("/api/v1/customers", {
            method: "POST",
            tenantSlug: slug,
            body: {
              name: name.trim(),
              phone: phone.trim() || null,
              email: email.trim() || null,
              gstin: gstin.trim() || null,
              stateCode: stateCode || null,
              billingAddress: address.trim() || null,
              creditLimit: canCredit && creditLimit.trim() ? creditLimit.trim() : "0",
              creditDays: canCredit ? Number.parseInt(creditDays, 10) || 0 : 0,
            },
          });
          setDone(`${res.name} added.`);
          setName(""); setPhone(""); setEmail(""); setGstin(""); setStateCode(""); setAddress(""); setCreditLimit(""); setCreditDays("0");
          router.refresh();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label className="label" htmlFor="cust-name">Name</label>
        <input id="cust-name" className="field" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer or business name" maxLength={100} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="cust-phone">Phone</label>
          <input id="cust-phone" className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" maxLength={30} />
        </div>
        <div>
          <label className="label" htmlFor="cust-state">State</label>
          <select id="cust-state" className="field" value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
            <option value="">Not recorded</option>
            {STATES.map((s) => (
              <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="cust-email">Email (optional)</label>
        <input id="cust-email" className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="accounts@customer.in" maxLength={160} />
      </div>
      <div>
        <label className="label" htmlFor="cust-gstin">GSTIN (optional)</label>
        <input id="cust-gstin" className="field mono uppercase" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="15-character GSTIN" maxLength={15} />
        <p className="hint mt-1.5">Validated for format, state and check digit. A GSTIN makes the customer B2B and fixes their place of supply.</p>
      </div>
      <div>
        <label className="label" htmlFor="cust-address">Billing address (optional)</label>
        <textarea id="cust-address" className="field" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
      </div>
      {canCredit ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="cust-limit">Credit limit</label>
            <input id="cust-limit" className="field mono" inputMode="decimal" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} placeholder="0.00" />
          </div>
          <div>
            <label className="label" htmlFor="cust-days">Credit days</label>
            <input id="cust-days" className="field mono" inputMode="numeric" value={creditDays} onChange={(e) => setCreditDays(e.target.value)} placeholder="0" />
          </div>
        </div>
      ) : (
        <p className="hint">Credit limits and terms are set by users with credit-approval rights. This customer starts with no credit.</p>
      )}
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok">{done}</div> : null}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary flex-1" disabled={busy}>{busy ? "Saving…" : "Save customer"}</button>
        <button type="button" className="btn btn-ghost" onClick={() => { setOpen(false); setError(null); }} disabled={busy}>Close</button>
      </div>
    </form>
  );
}

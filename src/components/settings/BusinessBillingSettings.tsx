"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { STATES } from "@/lib/india";
import type { SettingsContext } from "@/lib/settings/schemas";
import { businessSettingsEndpoint, tenantHeaderFor } from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { Chip, Notice } from "@/components/ui";

export default function BusinessBillingSettings({
  context,
  snapshot,
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
}) {
  const router = useRouter();
  const t = snapshot.tenant;
  const canEdit = snapshot.capabilities.canEditBusiness;

  const [form, setForm] = useState({
    name: t.name,
    legalName: t.legalName ?? "",
    addressLine: t.addressLine ?? "",
    city: t.city ?? "",
    pincode: t.pincode ?? "",
    phone: t.phone ?? "",
    email: t.email ?? "",
    stateCode: t.stateCode,
    gstin: t.gstin ?? "",
    pricesIncludeTax: t.pricesIncludeTax,
    invoiceRounding: t.invoiceRounding === "nearest" ? "nearest" : "none",
    discountApprovalPercent: t.discountApprovalPercent,
    invoiceSeries: t.invoiceSeries,
    defaultInvoiceNotes: t.defaultInvoiceNotes ?? "",
  });
  const [reason, setReason] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    setSaved(null);
  }

  function discard() {
    setForm({
      name: t.name,
      legalName: t.legalName ?? "",
      addressLine: t.addressLine ?? "",
      city: t.city ?? "",
      pincode: t.pincode ?? "",
      phone: t.phone ?? "",
      email: t.email ?? "",
      stateCode: t.stateCode,
      gstin: t.gstin ?? "",
      pricesIncludeTax: t.pricesIncludeTax,
      invoiceRounding: t.invoiceRounding === "nearest" ? "nearest" : "none",
      discountApprovalPercent: t.discountApprovalPercent,
      invoiceSeries: t.invoiceSeries,
      defaultInvoiceNotes: t.defaultInvoiceNotes ?? "",
    });
    setReason("");
    setDirty(false);
    setError(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        legalName: form.legalName.trim() || null,
        addressLine: form.addressLine.trim() || null,
        city: form.city.trim() || null,
        pincode: form.pincode.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        stateCode: form.stateCode,
        gstin: form.gstin.trim().toUpperCase() || null,
        pricesIncludeTax: form.pricesIncludeTax,
        invoiceRounding: form.invoiceRounding,
        discountApprovalPercent: form.discountApprovalPercent.trim() || "10",
        invoiceSeries: form.invoiceSeries.trim().toUpperCase(),
        defaultInvoiceNotes: form.defaultInvoiceNotes.trim() || null,
      };
      if (context.mode === "platform") {
        body.expectedVersion = t.settingsVersion;
        if (reason.trim()) body.reason = reason.trim();
      }
      await apiRequest(businessSettingsEndpoint(context), {
        method: "PATCH",
        tenantSlug: tenantHeaderFor(context),
        body,
      });
      setDirty(false);
      setReason("");
      setSaved("Business & billing settings saved. Issued invoices keep their original snapshot.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink">Business &amp; billing</h2>
          <p className="mt-1 text-xs text-ink-faint">
            Legal identity, contact details, GST registration, invoice numbering, and pricing policy. Changes affect future documents only.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty ? <Chip tone="amber">Unsaved changes</Chip> : null}
          <Chip tone={t.gstin ? "green" : "grey"}>{t.gstin ? "GST registered" : "Unregistered"}</Chip>
        </div>
      </div>

      {!canEdit ? (
        <Notice tone="info">You have read-only access to business settings.</Notice>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="bb-name">Business name</label>
          <input id="bb-name" className="field" disabled={!canEdit} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="bb-legal">Legal business name</label>
          <input id="bb-legal" className="field" disabled={!canEdit} value={form.legalName} onChange={(e) => set("legalName", e.target.value)} maxLength={120} />
        </div>
        <div>
          <label className="label" htmlFor="bb-phone">Contact phone</label>
          <input id="bb-phone" className="field" disabled={!canEdit} value={form.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} />
        </div>
        <div>
          <label className="label" htmlFor="bb-email">Business email</label>
          <input id="bb-email" className="field" type="email" disabled={!canEdit} value={form.email} onChange={(e) => set("email", e.target.value)} maxLength={160} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="bb-address">Address</label>
          <input id="bb-address" className="field" disabled={!canEdit} value={form.addressLine} onChange={(e) => set("addressLine", e.target.value)} maxLength={160} />
        </div>
        <div>
          <label className="label" htmlFor="bb-city">City</label>
          <input id="bb-city" className="field" disabled={!canEdit} value={form.city} onChange={(e) => set("city", e.target.value)} maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="bb-pin">PIN code</label>
          <input id="bb-pin" className="field" disabled={!canEdit} value={form.pincode} onChange={(e) => set("pincode", e.target.value)} maxLength={12} />
        </div>
        <div>
          <label className="label" htmlFor="bb-state">State of place of business</label>
          <select id="bb-state" className="field" disabled={!canEdit} value={form.stateCode} onChange={(e) => set("stateCode", e.target.value)}>
            {STATES.map((s) => (
              <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="bb-gstin">GSTIN (blank if unregistered)</label>
          <input id="bb-gstin" className="field mono uppercase" disabled={!canEdit} value={form.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} />
        </div>
        <div>
          <label className="label" htmlFor="bb-series">Invoice series</label>
          <input id="bb-series" className="field mono uppercase" disabled={!canEdit} value={form.invoiceSeries} onChange={(e) => set("invoiceSeries", e.target.value.toUpperCase())} maxLength={6} />
        </div>
        <div>
          <label className="label" htmlFor="bb-discount">Discount approval threshold (%)</label>
          <input id="bb-discount" className="field mono" disabled={!canEdit} inputMode="decimal" value={form.discountApprovalPercent} onChange={(e) => set("discountApprovalPercent", e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="bb-round">Invoice rounding</label>
          <select id="bb-round" className="field" disabled={!canEdit} value={form.invoiceRounding} onChange={(e) => set("invoiceRounding", e.target.value)}>
            <option value="none">Exact to the paisa (no rounding)</option>
            <option value="nearest">Round total to nearest whole unit</option>
          </select>
        </div>
        <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm text-ink">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
            disabled={!canEdit}
            checked={form.pricesIncludeTax}
            onChange={(e) => set("pricesIncludeTax", e.target.checked)}
          />
          <span>
            <span className="font-semibold">Selling prices include GST</span>
            <span className="mt-0.5 block text-xs text-ink-faint">MRP / tax-inclusive pricing for new bills.</span>
          </span>
        </label>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="bb-notes">Default invoice notes (optional)</label>
          <textarea
            id="bb-notes"
            className="field"
            rows={2}
            disabled={!canEdit}
            value={form.defaultInvoiceNotes}
            onChange={(e) => set("defaultInvoiceNotes", e.target.value)}
            maxLength={500}
            placeholder="e.g. Goods once sold will not be taken back without receipt."
          />
        </div>
        {context.mode === "platform" && canEdit ? (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="bb-reason">Admin change reason (optional, recommended)</label>
            <input
              id="bb-reason"
              className="field"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Updated GSTIN per owner request"
              maxLength={300}
            />
          </div>
        ) : null}
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {saved ? <Notice tone="ok">{saved}</Notice> : null}

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
          <button type="submit" disabled={busy || !dirty} className="btn btn-primary">
            {busy ? "Saving…" : "Save changes"}
          </button>
          {dirty ? (
            <button type="button" onClick={discard} disabled={busy} className="btn btn-outline">
              Discard changes
            </button>
          ) : null}
          <span className="ml-auto text-xs text-ink-faint">Revision v{t.settingsVersion}</span>
        </div>
      ) : null}
    </form>
  );
}

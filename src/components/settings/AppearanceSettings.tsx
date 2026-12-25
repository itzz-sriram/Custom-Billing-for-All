"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import type { SettingsContext } from "@/lib/settings/schemas";
import { appearanceSettingsEndpoint, tenantHeaderFor } from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { ACCENT_OPTIONS } from "@/components/ThemeProvider";
import { Chip, Notice } from "@/components/ui";

export default function AppearanceSettings({
  context,
  snapshot,
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
}) {
  const router = useRouter();
  const a = snapshot.appearance;
  const canEdit = snapshot.capabilities.canEditAppearance;

  const [form, setForm] = useState({
    brandName: a.brandName ?? "",
    primaryColor: a.primaryColor,
    secondaryColor: a.secondaryColor,
    theme: a.theme,
    density: a.density,
    sidebarCollapsed: a.sidebarCollapsed,
    productView: a.productView,
    defaultLandingPage: a.defaultLandingPage,
    invoiceTemplate: a.invoiceTemplate,
    receiptTemplate: a.receiptTemplate,
    receiptHeader: a.receiptHeader ?? "",
    receiptFooter: a.receiptFooter ?? "",
    showLogoOnInvoice: a.showLogoOnInvoice,
    showLogoOnReceipt: a.showLogoOnReceipt,
    logoDataUrl: a.logoDataUrl ?? null,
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

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Logo must be a PNG, JPEG, or WEBP image (SVG is blocked for security).");
      return;
    }
    if (file.size > 200 * 1024) {
      setError("Logo file must be 200 KB or smaller.");
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        set("logoDataUrl", reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const body: Record<string, unknown> = {
        ...form,
        brandName: form.brandName.trim() || null,
        receiptHeader: form.receiptHeader.trim() || null,
        receiptFooter: form.receiptFooter.trim() || null,
        expectedVersion: a.version,
      };
      if (context.mode === "platform" && reason.trim()) body.reason = reason.trim();
      await apiRequest(appearanceSettingsEndpoint(context), {
        method: "PATCH",
        tenantSlug: tenantHeaderFor(context),
        body,
      });
      setDirty(false);
      setReason("");
      setSaved("Appearance settings saved for this business workspace.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const swatch = ACCENT_OPTIONS.find((o) => o.id === form.primaryColor)?.swatch ?? "#12372a";

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink">Appearance &amp; branding</h2>
          <p className="mt-1 text-xs text-ink-faint">
            Business-wide defaults for {snapshot.tenant.name}. Previewing here never changes the platform console&apos;s own theme.
          </p>
        </div>
        {dirty ? <Chip tone="amber">Unsaved changes</Chip> : null}
      </div>

      {/* Live Preview */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
        <p className="label mb-2">Live preview</p>
        <div
          className="overflow-hidden rounded-xl border border-black/10 p-4 shadow-sm"
          style={{
            backgroundColor: form.theme === "dark" ? "#161e1a" : "#ffffff",
            color: form.theme === "dark" ? "#edf2ee" : "#14211b",
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {form.logoDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.logoDataUrl}
                  alt="Business logo preview"
                  className="h-9 w-9 rounded-lg border border-black/10 object-cover"
                />
              ) : (
                <span
                  className="grid h-8 w-8 place-items-center rounded-lg text-xs font-bold text-white"
                  style={{ backgroundColor: swatch }}
                >
                  {(form.brandName || snapshot.tenant.name).slice(0, 2).toUpperCase()}
                </span>
              )}
              <div>
                <p className="text-sm font-semibold">{form.brandName || snapshot.tenant.name}</p>
                <p className="text-[0.68rem] opacity-65">
                  {form.receiptHeader || "Tax invoice / receipt header"}
                </p>
              </div>
            </div>
            <span
              className="rounded-full px-3 py-1 text-[0.7rem] font-semibold text-white"
              style={{ backgroundColor: swatch }}
            >
              {form.invoiceTemplate} · {form.density}
            </span>
          </div>
          {form.receiptFooter ? (
            <p className="mt-3 border-t border-current/10 pt-2 text-[0.68rem] opacity-65">{form.receiptFooter}</p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
          <p className="label">Business logo</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {form.logoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.logoDataUrl} alt="Uploaded logo" className="h-12 w-12 rounded-xl border border-[var(--border)] object-cover" />
            ) : (
              <span className="grid h-12 w-12 place-items-center rounded-xl border border-dashed border-[var(--border-strong)] text-xs text-ink-faint">
                None
              </span>
            )}
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn btn-outline btn-sm cursor-pointer">
                  <span>{form.logoDataUrl ? "Replace logo" : "Upload logo"}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleLogoChange} />
                </label>
                {form.logoDataUrl ? (
                  <button type="button" onClick={() => set("logoDataUrl", null)} className="btn btn-ghost btn-sm text-[var(--color-danger)]">
                    Remove
                  </button>
                ) : null}
              </div>
            ) : null}
            <p className="text-[0.7rem] text-ink-faint">PNG, JPEG, or WEBP · max 200 KB. Stored safely per tenant.</p>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="ap-brand">Brand display name (optional)</label>
          <input id="ap-brand" className="field" disabled={!canEdit} value={form.brandName} onChange={(e) => set("brandName", e.target.value)} placeholder={snapshot.tenant.name} maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="ap-theme">Default theme</label>
          <select id="ap-theme" className="field" disabled={!canEdit} value={form.theme} onChange={(e) => set("theme", e.target.value as typeof form.theme)}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">System default</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <p className="label">Primary accent colour</p>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-4">
            {ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!canEdit}
                onClick={() => set("primaryColor", opt.id)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  form.primaryColor === opt.id ? "border-[var(--primary)] bg-[var(--accent-soft)] text-ink" : "border-[var(--border)] bg-[var(--surface)] text-ink-soft"
                }`}
              >
                <span className="h-4 w-4 rounded-full" style={{ backgroundColor: opt.swatch }} />
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="ap-density">Display density</label>
          <select id="ap-density" className="field" disabled={!canEdit} value={form.density} onChange={(e) => set("density", e.target.value as typeof form.density)}>
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-posview">Default POS product view</label>
          <select id="ap-posview" className="field" disabled={!canEdit} value={form.productView} onChange={(e) => set("productView", e.target.value as typeof form.productView)}>
            <option value="grid">Grid tiles</option>
            <option value="list">List rows</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-landing">Default landing page</label>
          <select id="ap-landing" className="field" disabled={!canEdit} value={form.defaultLandingPage} onChange={(e) => set("defaultLandingPage", e.target.value as typeof form.defaultLandingPage)}>
            <option value="dashboard">Dashboard</option>
            <option value="pos">Counter POS</option>
            <option value="invoices">Invoices</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-invtpl">Invoice layout</label>
          <select id="ap-invtpl" className="field" disabled={!canEdit} value={form.invoiceTemplate} onChange={(e) => set("invoiceTemplate", e.target.value as typeof form.invoiceTemplate)}>
            <option value="standard">Standard A4</option>
            <option value="compact">Compact A4</option>
            <option value="modern">Modern clean</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-rectpl">Thermal receipt width</label>
          <select id="ap-rectpl" className="field" disabled={!canEdit} value={form.receiptTemplate} onChange={(e) => set("receiptTemplate", e.target.value as typeof form.receiptTemplate)}>
            <option value="thermal_80mm">80 mm thermal</option>
            <option value="thermal_58mm">58 mm compact</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-header">Receipt header text</label>
          <input id="ap-header" className="field" disabled={!canEdit} value={form.receiptHeader} onChange={(e) => set("receiptHeader", e.target.value)} maxLength={160} placeholder="Optional tagline" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ap-footer">Receipt footer text</label>
          <input id="ap-footer" className="field" disabled={!canEdit} value={form.receiptFooter} onChange={(e) => set("receiptFooter", e.target.value)} maxLength={240} placeholder="e.g. Thank you for visiting!" />
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" disabled={!canEdit} checked={form.showLogoOnInvoice} onChange={(e) => set("showLogoOnInvoice", e.target.checked)} />
          Show logo on A4 invoices
        </label>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" disabled={!canEdit} checked={form.showLogoOnReceipt} onChange={(e) => set("showLogoOnReceipt", e.target.checked)} />
          Show logo on thermal receipts
        </label>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" disabled={!canEdit} checked={form.sidebarCollapsed} onChange={(e) => set("sidebarCollapsed", e.target.checked)} />
          Collapse sidebar by default
        </label>
        {context.mode === "platform" && canEdit ? (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="ap-reason">Admin change reason (optional)</label>
            <input id="ap-reason" className="field" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </div>
        ) : null}
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {saved ? <Notice tone="ok">{saved}</Notice> : null}

      {canEdit ? (
        <div className="flex items-center justify-between border-t border-[var(--border)] pt-4">
          <button type="submit" disabled={busy || !dirty} className="btn btn-primary">
            {busy ? "Saving…" : "Save appearance"}
          </button>
          <span className="text-xs text-ink-faint">Revision v{a.version}</span>
        </div>
      ) : null}
    </form>
  );
}

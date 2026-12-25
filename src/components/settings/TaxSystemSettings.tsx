"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import type { SettingsContext } from "@/lib/settings/schemas";
import { systemSettingsEndpoint, taxClassesEndpoint, taxClassItemEndpoint } from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { Chip, Notice } from "@/components/ui";
import TenantSettingsAudit, { type AuditRow } from "@/components/platform/TenantSettingsAudit";

export default function TaxSystemSettings({
  context,
  snapshot,
  auditEvents = [],
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
  auditEvents?: AuditRow[];
}) {
  const router = useRouter();
  const isPlatform = context.mode === "platform";
  const canEditTax = snapshot.capabilities.canEditTax && isPlatform;
  const canEditSystem = snapshot.capabilities.canEditSystem && isPlatform;

  const [timezone, setTimezone] = useState(snapshot.tenant.timezone);
  const [locale, setLocale] = useState(snapshot.tenant.locale);
  const [currency, setCurrency] = useState(snapshot.tenant.currency);
  const [fyMonth, setFyMonth] = useState(snapshot.tenant.fiscalYearStartMonth);

  const [tcName, setTcName] = useState("");
  const [tcKind, setTcKind] = useState<"gst" | "exempt" | "nil" | "non_gst">("gst");
  const [tcRate, setTcRate] = useState("18");
  const [tcHsn, setTcHsn] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function saveSystem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(systemSettingsEndpoint(context), {
        method: "PATCH",
        body: {
          timezone: timezone.trim(),
          locale: locale.trim(),
          currency: currency.trim().toUpperCase(),
          fiscalYearStartMonth: Number(fyMonth),
          expectedVersion: snapshot.tenant.settingsVersion,
        },
      });
      setDone("System settings saved.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addTaxClass(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(taxClassesEndpoint(context), {
        method: "POST",
        body: {
          name: tcName.trim(),
          kind: tcKind,
          rate: tcRate.trim(),
          hsnSac: tcHsn.trim() || null,
        },
      });
      setTcName("");
      setTcHsn("");
      setDone("Tax class created.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setDefaultTaxClass(id: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(taxClassItemEndpoint(context, id), {
        method: "PATCH",
        body: { isDefault: true },
      });
      setDone("Default tax class updated.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Tax &amp; system</h2>
        <p className="mt-1 text-xs text-ink-faint">
          Tax classes, locale, timezone, currency, onboarding state, and administrative change history.
        </p>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}

      {/* Tax classes */}
      <section>
        <h3 className="font-display text-lg text-ink">Tax classes</h3>
        <div className="mt-3 table-wrap rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Treatment</th>
                <th className="text-right">Rate</th>
                <th>Status</th>
                {canEditTax ? <th className="text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {snapshot.taxClasses.map((tc) => (
                <tr key={tc.id}>
                  <td>
                    <span className="font-medium text-ink">{tc.name}</span>
                    {tc.hsnSac ? <span className="block text-[0.7rem] text-ink-faint mono">HSN/SAC {tc.hsnSac}</span> : null}
                  </td>
                  <td className="text-xs text-ink-soft capitalize">{tc.kind.replace("_", " ")}</td>
                  <td className="num text-right">{Number(tc.rate).toFixed(2).replace(/\.?0+$/, "")}%</td>
                  <td>
                    {tc.isDefault ? <Chip tone="lime">Default</Chip> : <Chip tone={tc.status === "active" ? "green" : "grey"}>{tc.status}</Chip>}
                  </td>
                  {canEditTax ? (
                    <td className="text-right">
                      {!tc.isDefault && tc.status === "active" ? (
                        <button type="button" disabled={busy} onClick={() => setDefaultTaxClass(tc.id)} className="btn btn-ghost btn-sm">
                          Set default
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canEditTax ? (
          <form onSubmit={addTaxClass} className="mt-3 grid gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 sm:grid-cols-[1fr_120px_90px_110px_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="tc-name">Name</label>
              <input id="tc-name" required className="field field-sm" value={tcName} onChange={(e) => setTcName(e.target.value)} placeholder="e.g. GST 12%" />
            </div>
            <div>
              <label className="label" htmlFor="tc-kind">Kind</label>
              <select id="tc-kind" className="field field-sm" value={tcKind} onChange={(e) => setTcKind(e.target.value as typeof tcKind)}>
                <option value="gst">GST</option>
                <option value="exempt">Exempt</option>
                <option value="nil">Nil rated</option>
                <option value="non_gst">Non-GST</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="tc-rate">Rate %</label>
              <input id="tc-rate" required className="field field-sm mono" value={tcRate} onChange={(e) => setTcRate(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="tc-hsn">HSN/SAC</label>
              <input id="tc-hsn" className="field field-sm mono" value={tcHsn} onChange={(e) => setTcHsn(e.target.value)} />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Add</button>
          </form>
        ) : null}
      </section>

      {/* System settings */}
      <section className="border-t border-[var(--border)] pt-5">
        <h3 className="font-display text-lg text-ink">System configuration</h3>
        <form onSubmit={saveSystem} className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="sys-tz">Time zone</label>
            <input id="sys-tz" className="field" disabled={!canEditSystem} value={timezone} onChange={(e) => setTimezone(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="sys-locale">Locale</label>
            <input id="sys-locale" className="field" disabled={!canEditSystem} value={locale} onChange={(e) => setLocale(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="sys-curr">Currency</label>
            <input
              id="sys-curr"
              className="field mono uppercase"
              disabled={!canEditSystem || snapshot.planUsage.invoicesIssued > 0}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={4}
            />
            {snapshot.planUsage.invoicesIssued > 0 ? (
              <p className="hint mt-1">Locked after invoices have been issued.</p>
            ) : null}
          </div>
          <div>
            <label className="label" htmlFor="sys-fy">Fiscal year start month (1–12)</label>
            <input
              id="sys-fy"
              type="number"
              min={1}
              max={12}
              className="field mono"
              disabled={!canEditSystem || snapshot.planUsage.invoicesIssued > 0}
              value={fyMonth}
              onChange={(e) => setFyMonth(Number(e.target.value))}
            />
          </div>
          {canEditSystem ? (
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Save system settings</button>
            </div>
          ) : null}
        </form>
        <div className="mt-4 flex flex-wrap gap-2 text-xs text-ink-faint">
          <Chip tone={snapshot.tenant.onboardingComplete ? "green" : "amber"}>
            Onboarding: {snapshot.tenant.onboardingComplete ? "Complete" : "Incomplete"}
          </Chip>
          <Chip tone="grey">Country: {snapshot.tenant.country}</Chip>
          <Chip tone="grey">Issued invoices: {snapshot.planUsage.invoicesIssued}</Chip>
        </div>
      </section>

      {snapshot.capabilities.canViewAudit && isPlatform ? (
        <section className="border-t border-[var(--border)] pt-5">
          <h3 className="mb-3 font-display text-lg text-ink">Configuration audit history</h3>
          <TenantSettingsAudit events={auditEvents} />
        </section>
      ) : null}
    </div>
  );
}

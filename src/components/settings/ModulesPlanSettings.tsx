"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { MODULE_CODES, MODULES, PLAN_CODES, PLANS, type ModuleCode, type PlanCode } from "@/lib/features";
import type { SettingsContext } from "@/lib/settings/schemas";
import { modulesSettingsEndpoint, planSettingsEndpoint, tenantHeaderFor } from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { Chip, Notice } from "@/components/ui";
import { formatMoney } from "@/lib/money";

export default function ModulesPlanSettings({
  context,
  snapshot,
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
}) {
  const router = useRouter();
  const canModules = snapshot.capabilities.canManageModules;
  const canPlan = snapshot.capabilities.canChangePlan;

  const [busyMod, setBusyMod] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(snapshot.plan.code);
  const [planReason, setPlanReason] = useState("");
  const [planBusy, setPlanBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function toggleModule(code: ModuleCode, next: boolean) {
    setBusyMod(code);
    setError(null);
    setDone(null);
    try {
      await apiRequest(modulesSettingsEndpoint(context), {
        method: "PATCH",
        tenantSlug: tenantHeaderFor(context),
        body: { module: code, enabled: next },
      });
      setDone(`${MODULES[code].name} ${next ? "enabled" : "disabled"}.`);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyMod(null);
    }
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    if (planReason.trim().length < 3) {
      setError("Please enter a short reason for changing the plan.");
      return;
    }
    setPlanBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(planSettingsEndpoint(context), {
        method: "PATCH",
        body: { planCode: selectedPlan, reason: planReason.trim() },
      });
      setPlanReason("");
      setDone(`Plan updated to ${PLANS[selectedPlan].name}.`);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPlanBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Modules &amp; plan</h2>
        <p className="mt-1 text-xs text-ink-faint">
          Disabling a module preserves all historical records while blocking new writes and hiding navigation.
        </p>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}

      {/* Plan Assignment */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="label mb-0.5">Current plan</p>
            <p className="text-base font-semibold text-ink">{snapshot.plan.name}</p>
            <p className="text-xs text-ink-faint">
              Usage: {snapshot.planUsage.branches}/{snapshot.plan.limits.branches} branches ·{" "}
              {snapshot.planUsage.staff}/{snapshot.plan.limits.staff} staff ·{" "}
              {snapshot.planUsage.maxRegistersPerBranch}/{snapshot.plan.limits.registersPerBranch} max counters/branch
            </p>
          </div>
          <Chip tone="lime">
            {snapshot.plan.priceMonthly === 0
              ? "Pilot free"
              : `${formatMoney(String(snapshot.plan.priceMonthly), snapshot.plan.currency)} / mo`}
          </Chip>
        </div>

        {canPlan ? (
          <form onSubmit={savePlan} className="mt-4 grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-[180px_1fr_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="mp-plan">Assign plan</label>
              <select id="mp-plan" className="field field-sm" value={selectedPlan} onChange={(e) => setSelectedPlan(e.target.value as PlanCode)}>
                {PLAN_CODES.map((code) => (
                  <option key={code} value={code}>{PLANS[code].name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="mp-reason">Reason (required)</label>
              <input id="mp-reason" className="field field-sm" value={planReason} onChange={(e) => setPlanReason(e.target.value)} placeholder="e.g. Upgraded for additional branch" />
            </div>
            <button type="submit" disabled={planBusy || selectedPlan === snapshot.plan.code} className="btn btn-primary btn-sm">
              {planBusy ? "Updating…" : "Update plan"}
            </button>
          </form>
        ) : null}
        <p className="mt-2 text-[0.7rem] text-ink-faint">
          Note: Plan assignment updates feature limits only; subscription billing payments are not connected in this release.
        </p>
      </div>

      {/* Modules List */}
      <ul className="space-y-2.5">
        {MODULE_CODES.map((code) => {
          const def = MODULES[code];
          const on = Boolean(snapshot.modules[code]);
          const locked = Boolean(def.core || !canModules);
          return (
            <li key={code} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{def.name}</span>
                  {def.core ? <Chip tone="grey">Core · required</Chip> : null}
                  <Chip tone={on ? "green" : "grey"}>{on ? "Enabled" : "Disabled"}</Chip>
                </div>
                <p className="mt-1 text-xs text-ink-soft">{def.blurb}</p>
                {def.requires.length > 0 ? (
                  <p className="mt-1 text-[0.7rem] text-ink-faint">
                    Requires: {def.requires.map((r) => MODULES[r].name).join(", ")}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                disabled={locked || busyMod === code}
                onClick={() => toggleModule(code, !on)}
                className={`btn btn-sm ${on ? "btn-outline" : "btn-primary"}`}
              >
                {busyMod === code ? "Saving…" : def.core ? "Always on" : on ? "Disable" : "Enable"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

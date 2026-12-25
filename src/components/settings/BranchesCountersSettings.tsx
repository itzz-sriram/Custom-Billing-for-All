"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { STATES, stateName } from "@/lib/india";
import type { SettingsContext } from "@/lib/settings/schemas";
import {
  branchesEndpoint,
  branchItemEndpoint,
  registersEndpoint,
  registerItemEndpoint,
  tenantHeaderFor,
} from "@/lib/settings/settings-client";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import { Chip, Notice } from "@/components/ui";

export default function BranchesCountersSettings({
  context,
  snapshot,
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
}) {
  const router = useRouter();
  const canManage = snapshot.capabilities.canManageBranches;
  const isPlatform = context.mode === "platform";

  const [branchName, setBranchName] = useState("");
  const [branchState, setBranchState] = useState(snapshot.tenant.stateCode);
  const [branchCode, setBranchCode] = useState("");
  const [regBranch, setRegBranch] = useState(snapshot.branches.find((b) => b.status === "active")?.id ?? "");
  const [regName, setRegName] = useState("");
  const [regCode, setRegCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function createBranch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(branchesEndpoint(context), {
        method: "POST",
        tenantSlug: tenantHeaderFor(context),
        body: { name: branchName.trim(), stateCode: branchState, code: branchCode.trim() || null },
      });
      setBranchName("");
      setBranchCode("");
      setDone("Branch created.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function createRegister(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(registersEndpoint(context), {
        method: "POST",
        tenantSlug: tenantHeaderFor(context),
        body: { branchId: regBranch, name: regName.trim(), code: regCode.trim() || null },
      });
      setRegName("");
      setRegCode("");
      setDone("Counter created.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBranchStatus(branchId: string, currentStatus: string) {
    if (!isPlatform) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(branchItemEndpoint(context, branchId), {
        method: "PATCH",
        body: { status: currentStatus === "active" ? "archived" : "active" },
      });
      setDone("Branch status updated.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleRegisterActive(registerId: string, isActive: boolean) {
    if (!isPlatform) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiRequest(registerItemEndpoint(context, registerId), {
        method: "PATCH",
        body: { isActive: !isActive },
      });
      setDone("Counter status updated.");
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
        <h2 className="font-display text-xl text-ink">Branches &amp; counters</h2>
        <p className="mt-1 text-xs text-ink-faint">
          {snapshot.planUsage.branches} of {snapshot.plan.limits.branches} active branches used on {snapshot.plan.name} · up to {snapshot.plan.limits.registersPerBranch} counters per branch.
        </p>
      </div>

      <div className="space-y-3">
        {snapshot.branches.map((b) => {
          const regs = snapshot.registers.filter((r) => r.branchId === b.id);
          return (
            <div key={b.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {b.name} <span className="chip chip-grey ml-1">{b.code}</span>
                    {b.isDefault ? <span className="chip chip-lime ml-1">Default</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-faint">
                    {b.stateCode} · {stateName(b.stateCode)} · {b.timezone}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Chip tone={b.status === "active" ? "green" : "grey"}>{b.status === "active" ? "Active" : "Archived"}</Chip>
                  {isPlatform && canManage ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleBranchStatus(b.id, b.status)}
                      className="btn btn-outline btn-sm"
                    >
                      {b.status === "active" ? "Archive" : "Reactivate"}
                    </button>
                  ) : null}
                </div>
              </div>
              <ul className="mt-3 space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                {regs.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-soft">
                      {r.name} <span className="mono text-ink-faint">({r.code})</span>
                      {r.hasOpenShift ? <span className="chip chip-amber ml-2">Shift open</span> : null}
                    </span>
                    <div className="flex items-center gap-2">
                      <Chip tone={r.isActive ? "green" : "grey"}>{r.isActive ? "Active" : "Inactive"}</Chip>
                      {isPlatform && canManage ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleRegisterActive(r.id, r.isActive)}
                          className="btn btn-ghost btn-sm"
                        >
                          {r.isActive ? "Deactivate" : "Activate"}
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
                {regs.length === 0 ? <li className="text-xs text-ink-faint">No counters in this branch.</li> : null}
              </ul>
            </div>
          );
        })}
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}

      {canManage ? (
        <div className="grid gap-5 border-t border-[var(--border)] pt-5 lg:grid-cols-2">
          <form onSubmit={createBranch} className="space-y-3">
            <h3 className="label">Add a branch</h3>
            <input className="field" required value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="Branch name (e.g. T Nagar)" maxLength={80} />
            <div className="grid grid-cols-2 gap-2">
              <select className="field" value={branchState} onChange={(e) => setBranchState(e.target.value)}>
                {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
              </select>
              <input className="field mono uppercase" value={branchCode} onChange={(e) => setBranchCode(e.target.value)} placeholder="Code (e.g. BR2)" maxLength={8} />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Create branch</button>
          </form>

          <form onSubmit={createRegister} className="space-y-3">
            <h3 className="label">Add a counter (register)</h3>
            <select className="field" value={regBranch} onChange={(e) => setRegBranch(e.target.value)}>
              {snapshot.branches.filter((b) => b.status === "active").map((b) => (
                <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input className="field" required value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Counter name" maxLength={60} />
              <input className="field mono uppercase" value={regCode} onChange={(e) => setRegCode(e.target.value)} placeholder="Code (e.g. C2)" maxLength={8} />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Create counter</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

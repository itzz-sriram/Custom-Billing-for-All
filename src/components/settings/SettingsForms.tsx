"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { MODULES, MODULE_CODES, type ModuleCode } from "@/lib/features";
import { STATES } from "@/lib/india";

export type BusinessInitial = {
  name: string; legalName: string; gstin: string; stateCode: string; pricesIncludeTax: boolean;
  invoiceRounding: string; discountApprovalPercent: string; invoiceSeries: string; addressLine: string;
  city: string; pincode: string; phone: string; email: string;
};

export function BusinessSettingsForm({ slug, initial }: { slug: string; initial: BusinessInitial }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function set<K extends keyof BusinessInitial>(key: K, value: BusinessInitial[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        setDone(null);
        try {
          await apiRequest("/api/v1/settings/business", {
            method: "PATCH",
            tenantSlug: slug,
            body: {
              name: form.name.trim(),
              legalName: form.legalName.trim() || null,
              gstin: form.gstin.trim().toUpperCase() || null,
              stateCode: form.stateCode,
              pricesIncludeTax: form.pricesIncludeTax,
              invoiceRounding: form.invoiceRounding === "nearest" ? "nearest" : "none",
              discountApprovalPercent: form.discountApprovalPercent.trim() || "10",
              invoiceSeries: form.invoiceSeries.trim().toUpperCase(),
              addressLine: form.addressLine.trim() || null,
              city: form.city.trim() || null,
              pincode: form.pincode.trim() || null,
              phone: form.phone.trim() || null,
              email: form.email.trim() || null,
            },
          });
          setDone("Business settings saved. New documents use these values; issued documents keep their original snapshot.");
          router.refresh();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label className="label" htmlFor="set-name">Trading name</label>
        <input id="set-name" className="field" value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
      </div>
      <div>
        <label className="label" htmlFor="set-legal">Legal name (printed as issuer)</label>
        <input id="set-legal" className="field" value={form.legalName} onChange={(e) => set("legalName", e.target.value)} maxLength={120} />
      </div>
      <div>
        <label className="label" htmlFor="set-gstin">GSTIN (blank = unregistered)</label>
        <input id="set-gstin" className="field mono uppercase" value={form.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} placeholder="Leave blank to issue bills of supply" />
        <p className="hint mt-1.5">Validated for format, state code and check digit. Changing it never rewrites issued invoices; each invoice stores its own seller snapshot.</p>
      </div>
      <div>
        <label className="label" htmlFor="set-state">State of place of business</label>
        <select id="set-state" className="field" value={form.stateCode} onChange={(e) => set("stateCode", e.target.value)}>
          {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
        </select>
        <p className="hint mt-1.5">Intra-state supply splits tax into CGST + SGST; inter-state uses IGST. Branch state is the default seller state for counter sales.</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="set-address">Address line</label>
        <input id="set-address" className="field" value={form.addressLine} onChange={(e) => set("addressLine", e.target.value)} maxLength={160} />
      </div>
      <div>
        <label className="label" htmlFor="set-city">City</label>
        <input id="set-city" className="field" value={form.city} onChange={(e) => set("city", e.target.value)} maxLength={80} />
      </div>
      <div>
        <label className="label" htmlFor="set-pin">PIN code</label>
        <input id="set-pin" className="field" value={form.pincode} onChange={(e) => set("pincode", e.target.value)} maxLength={12} />
      </div>
      <div>
        <label className="label" htmlFor="set-phone">Phone</label>
        <input id="set-phone" className="field" value={form.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} />
      </div>
      <div>
        <label className="label" htmlFor="set-email">Email</label>
        <input id="set-email" className="field" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} maxLength={160} />
      </div>
      <div>
        <label className="label" htmlFor="set-series">Invoice series</label>
        <input id="set-series" className="field mono uppercase" value={form.invoiceSeries} onChange={(e) => set("invoiceSeries", e.target.value.toUpperCase())} maxLength={6} />
        <p className="hint mt-1.5">2–6 uppercase letters/digits. Numbers look like {form.invoiceSeries || "INV"}/2026-27/000001 and are allocated inside the posting transaction.</p>
      </div>
      <div>
        <label className="label" htmlFor="set-discount">Discount approval threshold (%)</label>
        <input id="set-discount" className="field mono" inputMode="decimal" value={form.discountApprovalPercent} onChange={(e) => set("discountApprovalPercent", e.target.value)} />
        <p className="hint mt-1.5">Discounts above this percentage need a user with sales.discount.override. Any discount needs a reason.</p>
      </div>
      <div>
        <label className="label" htmlFor="set-rounding">Invoice rounding</label>
        <select id="set-rounding" className="field" value={form.invoiceRounding} onChange={(e) => set("invoiceRounding", e.target.value)}>
          <option value="none">No rounding (exact to the paisa)</option>
          <option value="nearest">Round invoice total to the nearest whole unit</option>
        </select>
        <p className="hint mt-1.5">Any rounding is posted to its own account, never folded into revenue or tax.</p>
      </div>
      <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--color-line)] bg-white p-3.5 text-sm text-ink-soft sm:col-span-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-forest)]" checked={form.pricesIncludeTax} onChange={(e) => set("pricesIncludeTax", e.target.checked)} />
        <span>
          Selling prices include GST
          <span className="mt-1 block text-[0.74rem] leading-snug text-ink-faint">Applies to documents issued from now on. Inclusive prices extract tax from the entered price; exclusive prices add tax on top. Existing invoices keep their snapshot.</span>
        </span>
      </label>
      {error ? <div className="alert alert-error sm:col-span-2" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok sm:col-span-2">{done}</div> : null}
      <div className="sm:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save business settings"}</button>
      </div>
    </form>
  );
}

export function BranchRegisterForms({ slug, branches }: { slug: string; branches: { id: string; name: string; stateCode: string; code: string }[] }) {
  const router = useRouter();
  const [branchName, setBranchName] = useState("");
  const [branchState, setBranchState] = useState("33");
  const [branchCode, setBranchCode] = useState("");
  const [regBranch, setRegBranch] = useState(branches[0]?.id ?? "");
  const [regName, setRegName] = useState("");
  const [regCode, setRegCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function post(path: string, body: unknown, message: string, reset: () => void) {
    setBusy(true); setError(null); setDone(null);
    try {
      await apiRequest(path, { method: "POST", tenantSlug: slug, body });
      setDone(message);
      reset();
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div>
        <h3 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Add a branch</h3>
        <p className="hint mt-1.5">A branch has its own state (place of business), business day and stock. Users see the active branch chosen in the top bar.</p>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void post("/api/v1/branches", { name: branchName.trim(), stateCode: branchState, code: branchCode.trim() || null, timezone: null },
              "Branch created. Switch to it from the top bar to bill or hold stock there.", () => { setBranchName(""); setBranchCode(""); });
          }}
        >
          <div className="sm:col-span-2">
            <label className="label" htmlFor="br-name">Branch name</label>
            <input id="br-name" className="field" required value={branchName} onChange={(e) => setBranchName(e.target.value)} maxLength={80} placeholder="e.g. T Nagar Branch" />
          </div>
          <div>
            <label className="label" htmlFor="br-state">State</label>
            <select id="br-state" className="field" value={branchState} onChange={(e) => setBranchState(e.target.value)}>
              {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="br-code">Code (optional)</label>
            <input id="br-code" className="field mono uppercase" value={branchCode} onChange={(e) => setBranchCode(e.target.value)} maxLength={8} placeholder="BR2" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn btn-outline btn-sm" disabled={busy}>{busy ? "Saving…" : "Create branch"}</button>
          </div>
        </form>
      </div>
      <div>
        <h3 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Add a register</h3>
        <p className="hint mt-1.5">Registers belong to a branch. Each register has at most one open shift, enforced by a unique database index.</p>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void post("/api/v1/registers", { branchId: regBranch, name: regName.trim(), code: regCode.trim() || null },
              "Register created. Open a shift on it from the counter.", () => { setRegName(""); setRegCode(""); });
          }}
        >
          <div className="sm:col-span-2">
            <label className="label" htmlFor="reg-branch">Branch</label>
            <select id="reg-branch" className="field" value={regBranch} onChange={(e) => setRegBranch(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="reg-name">Register name</label>
            <input id="reg-name" className="field" required value={regName} onChange={(e) => setRegName(e.target.value)} maxLength={60} placeholder="e.g. Counter 2" />
          </div>
          <div>
            <label className="label" htmlFor="reg-code">Code (optional)</label>
            <input id="reg-code" className="field mono uppercase" value={regCode} onChange={(e) => setRegCode(e.target.value)} maxLength={8} placeholder="C2" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn btn-outline btn-sm" disabled={busy}>{busy ? "Saving…" : "Create register"}</button>
          </div>
        </form>
      </div>
      {error ? <div className="alert alert-error lg:col-span-2" role="alert">{error}</div> : null}
      {done ? <div className="alert alert-ok lg:col-span-2">{done}</div> : null}
    </div>
  );
}

export function ModuleToggles({
  slug,
  enabled,
  canManage,
}: {
  slug: string;
  enabled: Record<string, boolean>;
  canManage: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(code: ModuleCode, next: boolean) {
    setBusy(code); setError(null);
    try {
      await apiRequest("/api/v1/settings/modules", { method: "PATCH", tenantSlug: slug, body: { module: code, enabled: next } });
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {error ? <div className="alert alert-error mb-3" role="alert">{error}</div> : null}
      <ul className="space-y-2.5">
        {MODULE_CODES.map((code) => {
          const def = MODULES[code];
          const on = Boolean(enabled[code]);
          const locked = def.core || !canManage;
          return (
            <li key={code} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-white p-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">
                  {def.name} {def.core ? <span className="chip chip-grey ml-1">core</span> : null}
                  {on ? <span className="chip chip-green ml-1">enabled</span> : <span className="chip chip-grey ml-1">disabled</span>}
                </p>
                <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-soft">{def.blurb}</p>
                {def.requires.length > 0 ? (
                  <p className="hint mt-1">Requires: {def.requires.map((r) => MODULES[r].name).join(", ")}. Disabling keeps history readable and exportable; new writes are blocked with an explanation, and dependent modules must be disabled first.</p>
                ) : null}
              </div>
              <button
                type="button"
                className={`btn btn-sm ${on ? "btn-outline" : "btn-primary"}`}
                disabled={locked || busy === code}
                title={def.core ? "Core modules cannot be disabled" : !canManage ? "Needs settings.modules.write" : undefined}
                onClick={() => toggle(code, !on)}
              >
                {busy === code ? "Saving…" : def.core ? "Always on" : on ? "Disable" : "Enable"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

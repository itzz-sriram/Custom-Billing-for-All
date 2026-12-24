"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatMoney } from "@/lib/money";

export default function OpenShiftPanel({
  slug,
  registers,
  currency,
}: {
  slug: string;
  registers: { id: string; name: string }[];
  currency: string;
}) {
  const router = useRouter();
  const [registerId, setRegisterId] = useState(registers[0]?.id ?? "");
  const [openingFloat, setOpeningFloat] = useState("0.00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (registers.length === 0) {
    return (
      <div className="alert alert-warn max-w-xl">
        This branch has no active register. An owner or manager can add one in Settings → Branches &amp; registers before
        taking counter sales.
      </div>
    );
  }

  return (
    <div className="card max-w-xl p-6">
      <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Start the counter</p>
      <h2 className="mt-1 font-display text-2xl text-ink">Open a shift</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        A shift ties sales, receipts and cash refunds to a drawer. The opening float is the cash you start with — it is
        not a sale. Expected cash at close is the float plus posted cash receipts less cash refunds.
      </p>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await apiRequest("/api/v1/shifts", {
              method: "POST",
              tenantSlug: slug,
              body: { registerId, openingFloat: openingFloat.trim() || "0" },
            });
            router.refresh();
          } catch (e) {
            setError(errorMessage(e));
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="shift-register">Register</label>
          <select id="shift-register" className="field" value={registerId} onChange={(e) => setRegisterId(e.target.value)}>
            {registers.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="shift-float">Opening float ({currency})</label>
          <input id="shift-float" className="field mono" inputMode="decimal" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} placeholder="0.00" />
        </div>
        {error ? <div className="alert alert-error sm:col-span-2" role="alert">{error}</div> : null}
        <div className="sm:col-span-2">
          <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={busy}>
            {busy ? "Opening shift…" : `Open shift with ${formatMoney(openingFloat || "0", currency)} float`}
          </button>
          <p className="hint mt-2">Only one shift can be open per register at a time (enforced by a database index). Sign in as a cashier with counter rights to run your own.</p>
        </div>
      </form>
    </div>
  );
}

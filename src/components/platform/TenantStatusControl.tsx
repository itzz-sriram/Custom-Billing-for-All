"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";

export default function TenantStatusControl({ tenantId, tenantName, status }: { tenantId: string; tenantName: string; status: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspended = status === "suspended";

  async function act(action: "suspend" | "reactivate") {
    setBusy(true); setError(null);
    try {
      await apiRequest("/api/v1/platform/tenants/status", { method: "POST", body: { tenantId, action, reason: action === "suspend" ? reason.trim() : null } });
      setOpen(false);
      setReason("");
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className={`btn btn-sm ${suspended ? "btn-primary" : "btn-danger"}`} onClick={() => setOpen(true)}>
        {suspended ? "Reactivate…" : "Suspend…"}
      </button>
    );
  }

  return (
    <div className="w-[250px] rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-3 text-[0.76rem] text-ink-soft">
      {suspended ? (
        <p>Reactivate <strong>{tenantName}</strong>? Members will be able to sign in and post to the workspace again. Nothing is deleted either way.</p>
      ) : (
        <>
          <p>Suspend <strong>{tenantName}</strong>? Members lose access immediately; history is retained and every issued document and journal stays intact. A written reason is required.</p>
          <input className="field field-sm mt-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (min 5 characters)" maxLength={300} />
        </>
      )}
      {error ? <p className="mt-2 text-[0.72rem] text-[var(--color-danger)]">{error}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={`btn btn-sm ${suspended ? "btn-primary" : "btn-danger"}`} onClick={() => act(suspended ? "reactivate" : "suspend")} disabled={busy}>
          {busy ? "Working…" : suspended ? "Reactivate business" : "Suspend business"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setOpen(false); setError(null); }} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

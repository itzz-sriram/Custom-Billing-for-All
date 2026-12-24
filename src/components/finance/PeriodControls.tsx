"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage } from "@/lib/client";

export default function PeriodControls({
  slug,
  periodId,
  periodName,
  status,
  canClose,
}: {
  slug: string;
  periodId: string;
  periodName: string;
  status: string;
  canClose: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = status === "closed";

  if (!canClose) return null;

  async function act(action: "close" | "reopen") {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/v1/finance/periods", { method: "POST", tenantSlug: slug, body: { periodId, action, note: null } });
      setConfirming(false);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (closed) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => act("reopen")} disabled={busy}>
          {busy ? "Reopening…" : "Reopen period"}
        </button>
        {error ? <span className="text-[0.7rem] text-[var(--color-danger)]">{error}</span> : null}
      </div>
    );
  }

  if (!confirming) {
    return (
      <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirming(true)}>
        Close period…
      </button>
    );
  }

  return (
    <div className="max-w-[230px] rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-2.5 text-[0.74rem] text-ink-soft">
      <p>Close <strong>{periodName}</strong>? New invoices, purchases, payments, returns and adjustments dated in it will be refused until it is reopened.</p>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => act("close")} disabled={busy}>
          {busy ? "Closing…" : "Close period"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
      </div>
      {error ? <p className="mt-1.5 text-[0.72rem] text-[var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

"use client";

import Link from "next/link";

export default function TenantSettingsError({ reset }: { reset: () => void }) {
  return (
    <div className="card p-8 text-center">
      <h2 className="font-display text-2xl text-ink">Unable to load tenant settings</h2>
      <p className="mt-2 text-sm text-ink-soft">A temporary error occurred. Please try again or return to the tenant directory.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={reset} className="btn btn-primary btn-sm">Try again</button>
        <Link href="/platform/tenants" className="btn btn-outline btn-sm">Back to tenants</Link>
      </div>
    </div>
  );
}

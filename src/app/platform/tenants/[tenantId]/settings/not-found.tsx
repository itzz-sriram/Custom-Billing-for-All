import Link from "next/link";

export default function TenantSettingsNotFound() {
  return (
    <div className="card p-8 text-center">
      <h2 className="font-display text-2xl text-ink">Business not found</h2>
      <p className="mt-2 text-sm text-ink-soft">The requested tenant ID does not exist or may be invalid.</p>
      <div className="mt-5 flex justify-center">
        <Link href="/platform/tenants" className="btn btn-primary btn-sm">Back to tenants</Link>
      </div>
    </div>
  );
}

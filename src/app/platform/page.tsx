import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getSessionUser } from "@/lib/server/auth";
import { platformMetrics } from "@/lib/services/tenancy";
import { Stat, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import SignOutButton from "@/components/SignOutButton";
import TenantStatusControl from "@/components/platform/TenantStatusControl";
import { formatDateTime } from "@/lib/dates";
import { templateFor } from "@/lib/features";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Platform console" };

type TenantRow = {
  id: string; name: string; slug: string; status: string; plan_code: string; template: string; created_at: string;
  suspended_reason: string | null; branches: number; members: number; invoices: number; last_activity: string | null;
};

export default async function PlatformPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/platform");
  if (!user.isPlatformAdmin) {
    return (
      <div className="paper-grain grid min-h-screen place-items-center px-6">
        <div className="card max-w-md p-8 text-center">
          <Chip tone="red">Restricted</Chip>
          <h1 className="mt-3 font-display text-3xl text-ink">Platform administrators only</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            This console is a separate security boundary for {user.email}. Tenant workspaces are not reachable from here.
          </p>
          <Link href="/select-business" className="btn btn-primary mt-5">Back to business switcher</Link>
        </div>
      </div>
    );
  }

  const metrics = await platformMetrics();
  const tenantRes = await db.execute(sql`
    select t.id, t.name, t.slug, t.status, t.plan_code, t.template, t.created_at, t.suspended_reason,
      (select count(*)::int from branches b where b.tenant_id = t.id) as branches,
      (select count(*)::int from memberships m where m.tenant_id = t.id) as members,
      (select count(*)::int from invoices i where i.tenant_id = t.id and i.status = 'issued') as invoices,
      (select max(ae.created_at) from audit_events ae where ae.tenant_id = t.id) as last_activity
    from tenants t order by t.created_at desc limit 100
  `);
  const tenants = tenantRes.rows as TenantRow[];
  const auditRes = await db.execute(sql`
    select action, summary, actor_name, created_at from audit_events
    where actor_type = 'platform' or tenant_id is null
    order by created_at desc limit 12
  `);
  const platformAudit = auditRes.rows as { action: string; summary: string; actor_name: string; created_at: string }[];

  return (
    <div className="paper-grain min-h-screen">
      <header className="border-b border-[var(--color-line)] bg-white/70">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
            <div>
              <p className="font-display text-lg font-semibold leading-tight text-ink">Universal Billing · Platform console</p>
              <p className="text-[0.7rem] text-ink-faint">Separate security boundary · {user.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/select-business" className="btn btn-ghost btn-sm">Workspaces</Link>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Platform operations</p>
        <h1 className="mt-1 font-display text-4xl leading-tight text-ink">Tenant health at a glance.</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-soft">
          Aggregate counts only: this console never opens a tenant&apos;s invoices, customers, vouchers or files. Suspending a
          business is reversible, requires a written reason and is recorded in the audit trail. Impersonation is not implemented.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat tone="dark" label="Tenants" value={String(metrics.tenant_count ?? 0)} hint={`${metrics.active_tenants ?? 0} active · ${metrics.suspended_tenants ?? 0} suspended · ${metrics.onboarding_incomplete ?? 0} onboarding incomplete`} />
          <Stat label="Users" value={String(metrics.user_count ?? 0)} hint={`${metrics.active_sessions ?? 0} active session(s)`} />
          <Stat label="Issued invoices" value={String(metrics.invoices_issued ?? 0)} hint={`${metrics.invoices_last_30d ?? 0} issued in the last 30 days (aggregate count only)`} />
          <Stat label="Outbox backlog" value={String(metrics.outbox_pending ?? 0)} hint="Events queued for integration delivery. No delivery worker is enabled in this release, so events accumulate; this is not a failure in billing." />
        </div>

        {Number(metrics.outbox_pending) > 0 ? (
          <Notice tone="warn" className="mt-4">
            {metrics.outbox_pending} outbox event(s) are waiting because no webhook delivery worker is enabled in this release.
            Billing, stock and journals do not depend on delivery; do not enable webhook consumers until the worker and signing secrets are configured.
          </Notice>
        ) : null}

        <section className="card mt-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
            <div>
              <h2 className="font-display text-xl text-ink">Tenants</h2>
              <p className="mt-0.5 text-[0.78rem] text-ink-faint">Aggregate usage and lifecycle. No document drill-down by design.</p>
            </div>
            <Link href="/onboarding" className="btn btn-primary btn-sm">
              <Icon name="plus" className="h-4 w-4" /> Set up another business
            </Link>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Plan / template</th>
                  <th>Status</th>
                  <th className="text-right">Branches</th>
                  <th className="text-right">Members</th>
                  <th className="text-right">Issued invoices</th>
                  <th>Last activity</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <span className="font-semibold text-ink">{t.name}</span>
                      <span className="mt-0.5 block text-[0.7rem] text-ink-faint">/{t.slug}</span>
                      {t.status === "suspended" && t.suspended_reason ? (
                        <span className="mt-1 block text-[0.7rem] text-[var(--color-amber)]">Reason: {t.suspended_reason}</span>
                      ) : null}
                    </td>
                    <td className="text-[0.78rem] text-ink-soft">
                      {t.plan_code === "growth" ? "Growth" : "Starter pilot"}
                      <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{templateFor(t.template).name}</span>
                    </td>
                    <td>{t.status === "active" ? <Chip tone="green">Active</Chip> : <Chip tone="red">Suspended</Chip>}</td>
                    <td className="num text-right">{t.branches}</td>
                    <td className="num text-right">{t.members}</td>
                    <td className="num text-right">{t.invoices}</td>
                    <td className="whitespace-nowrap text-[0.74rem] text-ink-soft">{t.last_activity ? formatDateTime(t.last_activity) : "—"}</td>
                    <td className="align-top text-right">
                      <TenantStatusControl tenantId={t.id} tenantName={t.name} status={t.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <section className="card p-5">
            <h2 className="font-display text-xl text-ink">Control history</h2>
            <p className="mt-1 text-[0.78rem] text-ink-faint">Platform-level actions. Tenant audit trails are kept inside each tenant workspace; a platform administrator does not browse them here.</p>
            {platformAudit.length === 0 ? (
              <p className="mt-3 text-sm text-ink-faint">No platform actions recorded yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {platformAudit.map((a, index) => (
                  <li key={`${a.created_at}-${index}`} className="border-b border-[#efebe2] pb-3 last:border-b-0 last:pb-0">
                    <p className="text-[0.82rem] leading-snug text-ink">{a.summary}</p>
                    <p className="mt-1 text-[0.7rem] text-ink-faint">{a.actor_name} · {formatDateTime(a.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card p-5 text-[0.82rem] leading-relaxed text-ink-soft">
            <h2 className="font-display text-xl text-ink">What the platform console does not do</h2>
            <ul className="mt-3 space-y-2">
              <li>• Browse tenant invoices, customers, stock or journals. Support work is done inside the tenant under the owner&apos;s direction, not by silent impersonation.</li>
              <li>• Time-bound, tenant-approved support access grants are not implemented in this release; there is therefore no impersonation switch, banner or logged support session to abuse.</li>
              <li>• Create tenant staff memberships, edit roles or reset owner credentials from here. Owner access recovery is handled with the platform team through an audited offline procedure, not yet productised.</li>
              <li>• Bill tenants online. Plans are metadata and limits only; the subscription module is not enabled.</li>
              <li>• Run destructive tenant operations from the UI. Maintenance runbooks, backup/restore drills and job retries remain operator-run tasks at this stage.</li>
            </ul>
          </section>
        </div>
        <p className="mt-6 text-[0.74rem] leading-relaxed text-ink-faint">
          Suspension blocks every member from reaching the workspace (API and pages) and leaves all records intact, including issued
          invoices, journals, stock movements and audit events. Reactivation restores access without any data change.
        </p>
      </main>
    </div>
  );
}

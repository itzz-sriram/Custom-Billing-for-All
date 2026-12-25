import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePlatformPageAdmin } from "@/lib/server/platform-context";
import { platformMetrics } from "@/lib/services/tenancy";
import { Stat, Notice, Chip } from "@/components/ui";
import SignOutButton from "@/components/SignOutButton";
import TenantTable, { type PlatformTenantRow } from "@/components/platform/TenantTable";
import { formatDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Platform console" };

const PAGE_SIZE = 15;

export default async function PlatformPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePlatformPageAdmin("/platform");
  if (!user) {
    return (
      <div className="paper-grain grid min-h-screen place-items-center px-6">
        <div className="card max-w-md p-8 text-center">
          <Chip tone="red">Restricted</Chip>
          <h1 className="mt-3 font-display text-3xl text-ink">Platform administrators only</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            This console is a separate security boundary for Super Admins.
          </p>
          <Link href="/select-business" className="btn btn-primary mt-5">Back to business switcher</Link>
        </div>
      </div>
    );
  }

  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60);
  const status = typeof sp.status === "string" && ["all", "active", "suspended"].includes(sp.status) ? sp.status : "all";
  const plan = typeof sp.plan === "string" && ["all", "starter", "growth"].includes(sp.plan) ? sp.plan : "all";
  const template =
    typeof sp.template === "string" && ["all", "retail", "food_service", "services", "wholesale"].includes(sp.template)
      ? sp.template
      : "all";
  const page = Math.max(1, Math.min(1000, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1));
  const offset = (page - 1) * PAGE_SIZE;
  const like = `%${q}%`;

  const [metrics, countRes, tenantRes, auditRes] = await Promise.all([
    platformMetrics(),
    db.execute(sql`
      select count(*)::int as total from tenants t
      where (${status} = 'all' or t.status = ${status})
        and (${plan} = 'all' or t.plan_code = ${plan})
        and (${template} = 'all' or t.template = ${template})
        and (${q} = '' or t.name ilike ${like} or t.slug ilike ${like})
    `),
    db.execute(sql`
      select t.id, t.name, t.slug, t.status, t.plan_code, t.template, t.created_at, t.suspended_reason,
        (select count(*)::int from branches b where b.tenant_id = t.id) as branches,
        (select count(*)::int from memberships m where m.tenant_id = t.id) as members,
        (select count(*)::int from invoices i where i.tenant_id = t.id and i.status = 'issued') as invoices,
        (select max(ae.created_at) from audit_events ae where ae.tenant_id = t.id) as last_activity
      from tenants t
      where (${status} = 'all' or t.status = ${status})
        and (${plan} = 'all' or t.plan_code = ${plan})
        and (${template} = 'all' or t.template = ${template})
        and (${q} = '' or t.name ilike ${like} or t.slug ilike ${like})
      order by t.created_at desc
      limit ${PAGE_SIZE} offset ${offset}
    `),
    db.execute(sql`
      select action, summary, actor_name, created_at from audit_events
      where actor_type = 'platform' or tenant_id is null
      order by created_at desc limit 12
    `),
  ]);

  const total = (countRes.rows as { total: number }[])[0]?.total ?? 0;
  const tenants = tenantRes.rows as PlatformTenantRow[];
  const platformAudit = auditRes.rows as { action: string; summary: string; actor_name: string; created_at: string }[];

  return (
    <div className="paper-grain min-h-screen">
      <header className="border-b border-[var(--border)] bg-[var(--surface-header)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
            <div>
              <p className="font-display text-lg font-semibold leading-tight text-ink">Universal Billing · Platform console</p>
              <p className="text-[0.7rem] text-ink-faint">Super Admin · {user.email}</p>
            </div>
          </div>
          <nav className="flex items-center gap-2">
            <Link href="/platform/tenants" className="btn btn-outline btn-sm">Tenants</Link>
            <Link href="/select-business" className="btn btn-ghost btn-sm">Workspaces</Link>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Platform operations</p>
        <h1 className="mt-1 font-display text-4xl leading-tight text-ink">Tenant health &amp; configuration.</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-soft">
          Manage tenant settings (business profile, appearance, branches, modules, plan, staff &amp; tax rules) directly from this
          console. Every administrative change is strictly audited. Unrestricted browsing of tenant invoices, customer records,
          journals, and private files remains disabled.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            tone="dark"
            label="Tenants"
            value={String(metrics.tenant_count ?? 0)}
            hint={`${metrics.active_tenants ?? 0} active · ${metrics.suspended_tenants ?? 0} suspended`}
          />
          <Stat label="Users" value={String(metrics.user_count ?? 0)} hint={`${metrics.active_sessions ?? 0} active session(s)`} />
          <Stat label="Issued invoices" value={String(metrics.invoices_issued ?? 0)} hint={`${metrics.invoices_last_30d ?? 0} in the last 30 days`} />
          <Stat label="Outbox backlog" value={String(metrics.outbox_pending ?? 0)} hint="Queued integration events" />
        </div>

        <div className="mt-6">
          <TenantTable
            tenants={tenants}
            basePath="/platform"
            filters={{ q, status, plan, template }}
            pagination={{ page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), total }}
          />
        </div>

        <section className="card mt-6 p-5">
          <h2 className="font-display text-xl text-ink">Recent platform control history</h2>
          {platformAudit.length === 0 ? (
            <p className="mt-3 text-sm text-ink-faint">No platform actions recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {platformAudit.map((a, index) => (
                <li key={`${a.created_at}-${index}`} className="border-b border-[var(--border-subtle)] pb-3 last:border-b-0 last:pb-0">
                  <p className="text-[0.82rem] leading-snug text-ink">{a.summary}</p>
                  <p className="mt-1 text-[0.7rem] text-ink-faint">{a.actor_name} · {formatDateTime(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {Number(metrics.outbox_pending) > 0 ? (
          <Notice tone="info" className="mt-4">
            {metrics.outbox_pending} outbox event(s) are queued (webhook delivery worker is not enabled in this release).
          </Notice>
        ) : null}
      </main>
    </div>
  );
}

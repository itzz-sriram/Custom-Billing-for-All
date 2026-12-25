import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePlatformPageAdmin } from "@/lib/server/platform-context";
import { Chip, PageHeader } from "@/components/ui";
import SignOutButton from "@/components/SignOutButton";
import TenantTable, { type PlatformTenantRow } from "@/components/platform/TenantTable";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tenants · Platform console" };

const PAGE_SIZE = 20;

export default async function PlatformTenantsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePlatformPageAdmin("/platform/tenants");
  if (!user) {
    return (
      <div className="paper-grain grid min-h-screen place-items-center px-6">
        <div className="card max-w-md p-8 text-center">
          <Chip tone="red">Restricted</Chip>
          <h1 className="mt-3 font-display text-3xl text-ink">Platform administrators only</h1>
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

  const [countRes, tenantRes] = await Promise.all([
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
  ]);

  const total = (countRes.rows as { total: number }[])[0]?.total ?? 0;
  const tenants = tenantRes.rows as PlatformTenantRow[];

  return (
    <div className="paper-grain min-h-screen">
      <header className="border-b border-[var(--border)] bg-[var(--surface-header)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <Link href="/platform" className="flex items-center gap-2.5">
              <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
              <span className="font-display text-lg font-semibold text-ink">Platform console</span>
            </Link>
          </div>
          <nav className="flex items-center gap-2">
            <Link href="/platform" className="btn btn-ghost btn-sm">Overview</Link>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
        <PageHeader
          eyebrow="Platform directory"
          title="Tenants"
          description="Search, filter, and open configuration management for any registered business."
        />
        <TenantTable
          tenants={tenants}
          basePath="/platform/tenants"
          filters={{ q, status, plan, template }}
          pagination={{ page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), total }}
        />
      </main>
    </div>
  );
}

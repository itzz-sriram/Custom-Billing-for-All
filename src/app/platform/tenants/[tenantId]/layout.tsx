import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { isUuid } from "@/lib/ids";
import { requirePlatformPageAdmin } from "@/lib/server/platform-context";
import { Chip } from "@/components/ui";
import SignOutButton from "@/components/SignOutButton";
import TenantManagementHeader from "@/components/platform/TenantManagementHeader";

export const dynamic = "force-dynamic";

export default async function PlatformTenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  const user = await requirePlatformPageAdmin(`/platform/tenants/${tenantId}/settings`);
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

  if (!isUuid(tenantId)) notFound();

  const rows = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      status: tenants.status,
      planCode: tenants.planCode,
      template: tenants.template,
      createdAt: tenants.createdAt,
      updatedAt: tenants.updatedAt,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const tenant = rows[0];
  if (!tenant) notFound();

  return (
    <div className="paper-grain min-h-screen">
      <header className="border-b border-[var(--border)] bg-[var(--surface-header)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link href="/platform" className="flex items-center gap-2.5">
            <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
            <span className="font-display text-lg font-semibold text-ink">Platform console</span>
          </Link>
          <nav className="flex items-center gap-2">
            <Link href="/platform" className="btn btn-ghost btn-sm">Dashboard</Link>
            <Link href="/platform/tenants" className="btn btn-ghost btn-sm">Tenants</Link>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
        <TenantManagementHeader
          tenant={{
            ...tenant,
            createdAt: tenant.createdAt.toISOString(),
            updatedAt: tenant.updatedAt.toISOString(),
          }}
        />
        {children}
      </main>
    </div>
  );
}

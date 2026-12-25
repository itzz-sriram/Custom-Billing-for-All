import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { isUuid } from "@/lib/ids";
import { loadTenantSettingsAudit, loadTenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import SettingsWorkspace from "@/components/settings/SettingsWorkspace";
import { Skeleton } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Manage tenant settings" };

export default async function PlatformTenantSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantId } = await params;
  const sp = await searchParams;
  if (!isUuid(tenantId)) notFound();

  const [snapshot, auditEvents] = await Promise.all([
    loadTenantSettingsSnapshot(tenantId, {
      canEditBusiness: true,
      canEditAppearance: true,
      canManageBranches: true,
      canManageModules: true,
      canChangePlan: true,
      canManageStaff: true,
      canEditTax: true,
      canEditSystem: true,
      canViewAudit: true,
    }),
    loadTenantSettingsAudit(tenantId, 40),
  ]);

  const initialTab = typeof sp.tab === "string" ? sp.tab : "business";

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <SettingsWorkspace
        context={{ mode: "platform", tenantId: snapshot.tenant.id, tenantSlug: snapshot.tenant.slug }}
        snapshot={snapshot}
        initialTab={initialTab}
        basePath={`/platform/tenants/${snapshot.tenant.id}/settings`}
        auditEvents={auditEvents}
      />
    </Suspense>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Skeleton } from "@/components/ui";
import { loadTenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import SettingsWorkspace from "@/components/settings/SettingsWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const initialTab = typeof sp.tab === "string" ? sp.tab : "business";
  const actor = await requirePageActor(tenantSlug);

  const canSettings = can(actor, "settings.write");
  const canModules = can(actor, "settings.modules.write");
  const canStaff = can(actor, "settings.staff.manage");

  if (!(canSettings || canModules || canStaff)) {
    return (
      <div>
        <PageHeader eyebrow="Business" title="Settings" />
        <Notice tone="warn">
          Settings are limited to owners, managers, and staff administrators. You can toggle your personal theme from the top bar.
        </Notice>
      </div>
    );
  }

  const snapshot = await loadTenantSettingsSnapshot(actor.tenantId, {
    canEditBusiness: canSettings,
    canEditAppearance: canSettings,
    canManageBranches: canSettings,
    canManageModules: canModules,
    canChangePlan: false,
    canManageStaff: false,
    canEditTax: false,
    canEditSystem: false,
    canViewAudit: can(actor, "audit.read"),
  });

  return (
    <div>
      <PageHeader
        eyebrow={`Business · ${snapshot.tenant.slug}`}
        title="Settings"
        description="Configure your business profile, appearance, branches, modules, staff roles, and tax settings. Super Admin updates appear here automatically."
      />
      {!snapshot.tenant.onboardingComplete ? (
        <Notice tone="warn" className="mb-5">Onboarding is not marked complete. Finish setup before live billing.</Notice>
      ) : null}
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <SettingsWorkspace
          context={{ mode: "tenant", tenantId: snapshot.tenant.id, tenantSlug: snapshot.tenant.slug }}
          snapshot={snapshot}
          initialTab={initialTab}
          basePath={`/app/${tenantSlug}/settings`}
        />
      </Suspense>
    </div>
  );
}

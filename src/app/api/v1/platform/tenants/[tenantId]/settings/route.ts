import { type NextRequest } from "next/server";
import { ok, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { loadTenantSettingsSnapshot } from "@/lib/services/tenant-settings";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.settings.get", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const snapshot = await loadTenantSettingsSnapshot(pCtx.tenantId, {
      canEditBusiness: true,
      canEditAppearance: true,
      canManageBranches: true,
      canManageModules: true,
      canChangePlan: true,
      canManageStaff: true,
      canEditTax: true,
      canEditSystem: true,
      canViewAudit: true,
    });
    const res = ok(snapshot);
    res.headers.set("Cache-Control", "no-store");
    return res;
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { ok, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { loadTenantSettingsAudit } from "@/lib/services/tenant-settings";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.audit.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "audit.read");
    const events = await loadTenantSettingsAudit(pCtx.tenantId, 60);
    return ok({ events });
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { systemSettingsSchema } from "@/lib/settings/schemas";
import { updateSystemSettingsAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.system.update", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, systemSettingsSchema);
    const result = await updateSystemSettingsAsPlatform(pCtx, input);
    return ok({ updated: true, ...result });
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { moduleToggleSchema } from "@/lib/settings/schemas";
import { setModuleEnabledAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.modules.update", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, moduleToggleSchema);
    await setModuleEnabledAsPlatform(pCtx, input.module, input.enabled, input.reason);
    return ok({ module: input.module, enabled: input.enabled });
  });
}

export const dynamic = "force-dynamic";

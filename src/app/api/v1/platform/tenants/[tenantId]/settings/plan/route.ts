import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { planUpdateSchema } from "@/lib/settings/schemas";
import { updateTenantPlanAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.plan.update", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, planUpdateSchema);
    await updateTenantPlanAsPlatform(pCtx, input);
    return ok({ updated: true, planCode: input.planCode });
  });
}

export const dynamic = "force-dynamic";

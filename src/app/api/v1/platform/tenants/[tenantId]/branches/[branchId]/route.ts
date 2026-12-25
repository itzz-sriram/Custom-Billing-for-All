import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { branchUpdateSchema } from "@/lib/settings/schemas";
import { updateBranchAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string; branchId: string }> }) {
  return route("platform.tenant.branches.update", async () => {
    assertSameOrigin(req);
    const { tenantId, branchId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const validBranchId = requireUuid(branchId, "branchId");
    const input = await parseJson(req, branchUpdateSchema);
    await updateBranchAsPlatform(pCtx, validBranchId, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

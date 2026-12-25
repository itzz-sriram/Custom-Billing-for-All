import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { taxClassUpdateSchema } from "@/lib/settings/schemas";
import { updateTaxClassAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string; taxClassId: string }> }) {
  return route("platform.tenant.tax_classes.update", async () => {
    assertSameOrigin(req);
    const { tenantId, taxClassId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const validId = requireUuid(taxClassId, "taxClassId");
    const input = await parseJson(req, taxClassUpdateSchema);
    await updateTaxClassAsPlatform(pCtx, validId, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

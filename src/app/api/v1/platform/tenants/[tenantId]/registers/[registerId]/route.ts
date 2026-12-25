import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { registerUpdateSchema } from "@/lib/settings/schemas";
import { updateRegisterAsPlatform } from "@/lib/services/platform-tenancy";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string; registerId: string }> }) {
  return route("platform.tenant.registers.update", async () => {
    assertSameOrigin(req);
    const { tenantId, registerId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const validRegisterId = requireUuid(registerId, "registerId");
    const input = await parseJson(req, registerUpdateSchema);
    await updateRegisterAsPlatform(pCtx, validRegisterId, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

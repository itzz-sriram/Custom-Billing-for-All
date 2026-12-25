import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { appearanceSettingsSchema } from "@/lib/settings/schemas";
import { updateTenantAppearanceAsPlatform } from "@/lib/services/appearance";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.appearance.update", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, appearanceSettingsSchema);
    const updated = await updateTenantAppearanceAsPlatform(pCtx, input);
    return ok(updated);
  });
}

export const dynamic = "force-dynamic";

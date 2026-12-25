import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { rolePermissionsUpdateSchema } from "@/lib/settings/schemas";
import { updateRolePermissionsAsPlatform } from "@/lib/services/staff";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string; roleId: string }> }) {
  return route("platform.tenant.roles.update", async () => {
    assertSameOrigin(req);
    const { tenantId, roleId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const validRoleId = requireUuid(roleId, "roleId");
    const input = await parseJson(req, rolePermissionsUpdateSchema);
    await updateRolePermissionsAsPlatform(pCtx, validRoleId, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { requirePlatformTenantContext } from "@/lib/server/platform-context";
import { staffUpdateSchema } from "@/lib/settings/schemas";
import { updateStaffMembershipAsPlatform } from "@/lib/services/staff";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tenantId: string; membershipId: string }> }) {
  return route("platform.tenant.staff.update", async () => {
    assertSameOrigin(req);
    const { tenantId, membershipId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const validMembershipId = requireUuid(membershipId, "membershipId");
    const input = await parseJson(req, staffUpdateSchema);
    await updateStaffMembershipAsPlatform(pCtx, validMembershipId, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

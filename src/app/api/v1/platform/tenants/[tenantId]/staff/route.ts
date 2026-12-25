import { type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, roles, users } from "@/db/schema";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { staffAddSchema } from "@/lib/settings/schemas";
import { addExistingStaffAsPlatform } from "@/lib/services/staff";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.staff.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const staff = await db
      .select({
        membershipId: memberships.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        roleId: roles.id,
        roleCode: roles.code,
        roleName: roles.name,
        status: memberships.status,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(eq(memberships.tenantId, pCtx.tenantId))
      .orderBy(asc(roles.name), asc(users.name));
    return ok({ staff });
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.staff.add", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, staffAddSchema);
    const result = await addExistingStaffAsPlatform(pCtx, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

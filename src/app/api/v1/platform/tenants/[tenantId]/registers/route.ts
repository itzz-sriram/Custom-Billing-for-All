import { type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { registers } from "@/db/schema";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { registerCreateSchema } from "@/lib/settings/schemas";
import { createRegisterAsPlatform } from "@/lib/services/platform-tenancy";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.registers.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const rows = await db.select().from(registers).where(eq(registers.tenantId, pCtx.tenantId)).orderBy(asc(registers.name));
    return ok({ registers: rows });
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.registers.create", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, registerCreateSchema);
    const result = await createRegisterAsPlatform(pCtx, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches } from "@/db/schema";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { branchCreateSchema } from "@/lib/settings/schemas";
import { createBranchAsPlatform } from "@/lib/services/platform-tenancy";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.branches.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const rows = await db.select().from(branches).where(eq(branches.tenantId, pCtx.tenantId)).orderBy(asc(branches.createdAt));
    return ok({ branches: rows });
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.branches.create", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, branchCreateSchema);
    const result = await createBranchAsPlatform(pCtx, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

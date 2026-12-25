import { type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { taxClasses } from "@/db/schema";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { taxClassCreateSchema } from "@/lib/settings/schemas";
import { createTaxClassAsPlatform } from "@/lib/services/platform-tenancy";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.tax_classes.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const rows = await db.select().from(taxClasses).where(eq(taxClasses.tenantId, pCtx.tenantId)).orderBy(asc(taxClasses.name));
    return ok({ taxClasses: rows });
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.tax_classes.create", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    const input = await parseJson(req, taxClassCreateSchema);
    const result = await createTaxClassAsPlatform(pCtx, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

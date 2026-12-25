import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { ApiError } from "@/lib/errors";
import { getSessionUser, type SessionUser } from "@/lib/server/auth";
import { isUuid } from "@/lib/ids";

export const PLATFORM_TENANT_CAPABILITIES = [
  "settings.read",
  "settings.business.write",
  "settings.appearance.write",
  "settings.branches.write",
  "settings.modules.write",
  "settings.plan.write",
  "settings.staff.write",
  "settings.tax.write",
  "settings.system.write",
  "audit.read",
] as const;

export type PlatformCapability = (typeof PLATFORM_TENANT_CAPABILITIES)[number];

export type PlatformTenantContext = {
  actorType: "platform";
  userId: string;
  userName: string;
  userEmail: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  tenantStatus: string;
  planCode: string;
  timezone: string;
  capabilities: readonly PlatformCapability[];
};

/** API guard: require an authenticated database-backed platform administrator. */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
  if (!user.isPlatformAdmin) throw new ApiError("FORBIDDEN", "Platform administrators only");
  return user;
}

/** Page guard: redirect unauthenticated visitors; return null if signed in but not platform admin. */
export async function requirePlatformPageAdmin(nextPath = "/platform"): Promise<SessionUser | null> {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (!user.isPlatformAdmin) return null;
  return user;
}

/**
 * Resolve a restricted PlatformTenantContext for an explicit tenant UUID.
 * Never creates a fake tenant membership and never touches ub_branch cookies.
 * Suspended tenants remain editable for configuration only; operational billing stays blocked.
 */
export async function requirePlatformTenantContext(tenantId: string): Promise<PlatformTenantContext> {
  const admin = await requirePlatformAdmin();
  if (!isUuid(tenantId)) {
    throw new ApiError("VALIDATION_ERROR", "Invalid tenant identifier");
  }
  const rows = await db
    .select({
      id: tenants.id,
      slug: tenants.slug,
      name: tenants.name,
      status: tenants.status,
      planCode: tenants.planCode,
      timezone: tenants.timezone,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  const tenant = rows[0];
  if (!tenant) {
    throw new ApiError("NOT_FOUND", "Business not found");
  }
  return {
    actorType: "platform",
    userId: admin.id,
    userName: admin.name,
    userEmail: admin.email,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    tenantStatus: tenant.status,
    planCode: tenant.planCode,
    timezone: tenant.timezone,
    capabilities: PLATFORM_TENANT_CAPABILITIES,
  };
}

export function requirePlatformTenantCapability(
  ctx: PlatformTenantContext,
  capability: PlatformCapability,
): void {
  if (ctx.actorType !== "platform" || !ctx.capabilities.includes(capability)) {
    throw new ApiError("FORBIDDEN", `Missing platform capability: ${capability}`);
  }
}

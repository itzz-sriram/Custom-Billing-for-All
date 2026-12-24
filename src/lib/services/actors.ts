import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches, memberships, rolePermissions, roles, tenants, tenantModules, users } from "@/db/schema";
import { todayInTz } from "@/lib/dates";
import { ApiError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";

/**
 * Build an Actor for scripts, seeds and tests without HTTP/cookies.
 * Mirrors the request-time resolver: membership + role permissions + modules + branch.
 */
export async function loadServiceActor(
  tenantId: string,
  email: string,
  branchIdOverride?: string,
): Promise<Actor> {
  const tRows = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const tenant = tRows[0];
  if (!tenant) throw new ApiError("NOT_FOUND", "Tenant not found");
  const uRows = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  const user = uRows[0];
  if (!user) throw new ApiError("NOT_FOUND", `User ${email} not found`);

  const mRows = await db
    .select({ roleId: roles.id, roleCode: roles.code, roleName: roles.name })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, user.id), eq(memberships.status, "active")))
    .limit(1);
  const membership = mRows[0];
  if (!membership) throw new ApiError("FORBIDDEN", `${email} is not a member of this tenant`);

  const perms = await db
    .select({ permission: rolePermissions.permission, effect: rolePermissions.effect })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, membership.roleId));
  const denied = new Set(perms.filter((p) => p.effect === "deny").map((p) => p.permission));
  const permissions = perms.filter((p) => p.effect === "allow" && !denied.has(p.permission)).map((p) => p.permission);

  const mods = await db
    .select({ code: tenantModules.moduleCode })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.enabled, true)));

  const branchRows = await db
    .select()
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), eq(branches.status, "active")))
    .orderBy(asc(branches.createdAt));
  const branch = branchRows.find((b) => b.id === branchIdOverride) ?? branchRows.find((b) => b.isDefault) ?? branchRows[0];
  if (!branch) throw new ApiError("FORBIDDEN", "Tenant has no active branch");

  return {
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    isPlatformAdmin: user.isPlatformAdmin,
    actorType: user.isPlatformAdmin ? "platform" : "user",
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    legalName: tenant.legalName,
    tenantStatus: tenant.status,
    currency: tenant.currency,
    country: tenant.country,
    timezone: tenant.timezone,
    locale: tenant.locale,
    gstin: tenant.gstin,
    stateCode: tenant.stateCode,
    pricesIncludeTax: tenant.pricesIncludeTax,
    invoiceRounding: tenant.invoiceRounding === "nearest" ? "nearest" : "none",
    invoiceSeries: tenant.invoiceSeries,
    discountApprovalPercent: tenant.discountApprovalPercent,
    fiscalYearStartMonth: tenant.fiscalYearStartMonth,
    planCode: tenant.planCode,
    template: tenant.template,
    roleCode: membership.roleCode,
    roleName: membership.roleName,
    permissions,
    modules: mods.map((m) => m.code),
    branchId: branch.id,
    branchName: branch.name,
    branchStateCode: branch.stateCode,
    branchTimezone: branch.timezone || tenant.timezone,
    businessDate: todayInTz(branch.timezone || tenant.timezone),
  };
}

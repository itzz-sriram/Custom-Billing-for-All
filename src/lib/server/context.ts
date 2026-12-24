import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  memberships,
  rolePermissions,
  roles,
  tenants,
  tenantModules,
} from "@/db/schema";
import { todayInTz } from "@/lib/dates";
import { ApiError } from "@/lib/errors";
import { getSessionUser } from "@/lib/server/auth";
import type { Actor } from "@/lib/actor";

export type ActorFailure = "unauthenticated" | "not_member" | "suspended" | "no_branch";

export type ActorResult = { actor: Actor | null; failure?: ActorFailure };

/** Resolve the acting user's membership, role, modules and branch for a tenant slug. */
async function resolveActor(slug: string): Promise<ActorResult> {
  const user = await getSessionUser();
  if (!user) return { actor: null, failure: "unauthenticated" };

  const rows = await db
    .select({
      tenant: tenants,
      membershipId: memberships.id,
      membershipStatus: memberships.status,
      roleId: roles.id,
      roleCode: roles.code,
      roleName: roles.name,
    })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(tenants.slug, slug), eq(memberships.userId, user.id), eq(memberships.status, "active")))
    .limit(1);
  const row = rows[0];
  if (!row) return { actor: null, failure: "not_member" };
  const tenant = row.tenant;
  if (tenant.status !== "active") return { actor: null, failure: "suspended" };

  const perms = await db
    .select({ permission: rolePermissions.permission, effect: rolePermissions.effect })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, row.roleId));
  const denied = new Set(perms.filter((p) => p.effect === "deny").map((p) => p.permission));
  const permissions = perms.filter((p) => p.effect === "allow" && !denied.has(p.permission)).map((p) => p.permission);

  const moduleRows = await db
    .select({ code: tenantModules.moduleCode })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenant.id), eq(tenantModules.enabled, true)));
  const modules = moduleRows.map((m) => m.code);

  const branchRows = await db
    .select()
    .from(branches)
    .where(and(eq(branches.tenantId, tenant.id), eq(branches.status, "active")));
  if (branchRows.length === 0) return { actor: null, failure: "no_branch" };

  const jar = await cookies();
  const cookieBranch = jar.get("ub_branch")?.value ?? "";
  const [cookieTenantId, cookieBranchId] = cookieBranch.split(":");
  let branch = cookieTenantId === tenant.id ? branchRows.find((b) => b.id === cookieBranchId) : undefined;
  if (!branch) branch = branchRows.find((b) => b.isDefault) ?? branchRows[0];

  return {
    actor: {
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
      roleCode: row.roleCode,
      roleName: row.roleName,
      permissions,
      modules,
      branchId: branch.id,
      branchName: branch.name,
      branchStateCode: branch.stateCode,
      branchTimezone: branch.timezone || tenant.timezone,
      businessDate: todayInTz(branch.timezone || tenant.timezone),
    },
  };
}

/** Per-request memoised actor lookup for server components. */
export const getActor = cache(resolveActor);

/** Page guard: redirects unauthenticated or non-member visitors; suspended handled by layout. */
export async function requirePageActor(slug: string): Promise<Actor> {
  const result = await getActor(slug);
  if (result.actor) return result.actor;
  if (result.failure === "unauthenticated") {
    redirect(`/login?next=${encodeURIComponent(`/app/${slug}`)}`);
  }
  redirect("/select-business");
}

/** API guard with ProblemDetails-style errors. Tenant is a selector, membership is authority. */
export async function loadActorFromRequest(slug: string): Promise<Actor> {
  const result = await getActor(slug);
  if (result.actor) return result.actor;
  switch (result.failure) {
    case "unauthenticated":
      throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    case "suspended":
      throw new ApiError("TENANT_SUSPENDED", "This business is suspended");
    case "no_branch":
      throw new ApiError("BRANCH_FORBIDDEN", "No active branch exists for this business");
    default:
      throw new ApiError("NOT_FOUND", "Business not found");
  }
}

export { requirePermission, requireModule, hasModule } from "@/lib/guards";

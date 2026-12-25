import { asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, memberships, registers, rolePermissions, roles, taxClasses, tenants, users } from "@/db/schema";
import { MODULE_CODES, MODULES, PLANS, type PlanCode } from "@/lib/features";
import { getTenantAppearance, type AppearanceDTO } from "@/lib/services/appearance";
import { ApiError } from "@/lib/errors";

export type SettingsCapabilities = {
  canEditBusiness: boolean;
  canEditAppearance: boolean;
  canManageBranches: boolean;
  canManageModules: boolean;
  canChangePlan: boolean;
  canManageStaff: boolean;
  canEditTax: boolean;
  canEditSystem: boolean;
  canViewAudit: boolean;
};

export type TenantSettingsSnapshot = {
  tenant: {
    id: string;
    slug: string;
    name: string;
    legalName: string | null;
    status: string;
    country: string;
    currency: string;
    timezone: string;
    locale: string;
    gstin: string | null;
    stateCode: string;
    pricesIncludeTax: boolean;
    fiscalYearStartMonth: number;
    invoiceRounding: string;
    invoiceSeries: string;
    discountApprovalPercent: string;
    defaultInvoiceNotes: string | null;
    planCode: PlanCode;
    template: string;
    phone: string | null;
    email: string | null;
    addressLine: string | null;
    city: string | null;
    pincode: string | null;
    onboardingComplete: boolean;
    settingsVersion: number;
    createdAt: string;
    updatedAt: string;
  };
  appearance: AppearanceDTO;
  branches: {
    id: string;
    name: string;
    code: string;
    stateCode: string;
    timezone: string;
    address: string | null;
    isDefault: boolean;
    status: string;
  }[];
  registers: {
    id: string;
    branchId: string;
    name: string;
    code: string;
    isActive: boolean;
    hasOpenShift: boolean;
  }[];
  modules: Record<string, boolean>;
  plan: {
    code: PlanCode;
    name: string;
    blurb: string;
    priceMonthly: number | null;
    currency: string;
    limits: { branches: number; registersPerBranch: number; staff: number };
  };
  planUsage: {
    branches: number;
    staff: number;
    maxRegistersPerBranch: number;
    invoicesIssued: number;
  };
  staff: {
    membershipId: string;
    userId: string;
    name: string;
    email: string;
    roleId: string;
    roleCode: string;
    roleName: string;
    status: string;
    joinedAt: string;
  }[];
  roles: {
    id: string;
    code: string;
    name: string;
    permissions: string[];
  }[];
  taxClasses: {
    id: string;
    name: string;
    kind: string;
    rate: string;
    hsnSac: string | null;
    isDefault: boolean;
    status: string;
  }[];
  capabilities: SettingsCapabilities;
};

/**
 * Shared server-only settings loader for both tenant workspace and Super Admin console.
 * Never returns password hashes, tokens, invoices, or customer records.
 */
export async function loadTenantSettingsSnapshot(
  tenantId: string,
  capabilities: SettingsCapabilities,
): Promise<TenantSettingsSnapshot> {
  const [
    tenantRows,
    appearance,
    branchRows,
    registerRows,
    openShiftsRes,
    moduleRes,
    staffRows,
    roleRows,
    rolePermRows,
    taxRows,
    invCountRes,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    getTenantAppearance(tenantId),
    db.select().from(branches).where(eq(branches.tenantId, tenantId)).orderBy(asc(branches.createdAt)),
    db.select().from(registers).where(eq(registers.tenantId, tenantId)).orderBy(asc(registers.name)),
    db.execute(sql`select register_id from shifts where tenant_id = ${tenantId} and status = 'open'`),
    db.execute(sql`select module_code, enabled from tenant_modules where tenant_id = ${tenantId}`),
    db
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
      .where(eq(memberships.tenantId, tenantId))
      .orderBy(asc(roles.name), asc(users.name)),
    db.select().from(roles).where(eq(roles.tenantId, tenantId)).orderBy(asc(roles.name)),
    db
      .select({ roleId: rolePermissions.roleId, permission: rolePermissions.permission, effect: rolePermissions.effect })
      .from(rolePermissions)
      .where(eq(rolePermissions.tenantId, tenantId)),
    db.select().from(taxClasses).where(eq(taxClasses.tenantId, tenantId)).orderBy(asc(taxClasses.name)),
    db.execute(sql`select count(*)::int as cnt from invoices where tenant_id = ${tenantId} and status = 'issued'`),
  ]);

  const tenant = tenantRows[0];
  if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");

  const openShiftRegs = new Set((openShiftsRes.rows as { register_id: string }[]).map((r) => r.register_id));
  const moduleMap: Record<string, boolean> = {};
  for (const r of moduleRes.rows as { module_code: string; enabled: boolean }[]) {
    moduleMap[r.module_code] = r.enabled;
  }
  const normalizedModules = Object.fromEntries(
    MODULE_CODES.map((code) => [code, moduleMap[code] ?? Boolean(MODULES[code].core)]),
  );

  const permsByRole = new Map<string, string[]>();
  for (const p of rolePermRows) {
    if (p.effect !== "allow") continue;
    const list = permsByRole.get(p.roleId) ?? [];
    list.push(p.permission);
    permsByRole.set(p.roleId, list);
  }

  const planCode: PlanCode = tenant.planCode in PLANS ? (tenant.planCode as PlanCode) : "starter";
  const planDef = PLANS[planCode];

  const activeBranches = branchRows.filter((b) => b.status === "active").length;
  const activeStaff = staffRows.filter((s) => s.status === "active").length;
  const regCountByBranch = new Map<string, number>();
  for (const r of registerRows) {
    if (!r.isActive) continue;
    regCountByBranch.set(r.branchId, (regCountByBranch.get(r.branchId) ?? 0) + 1);
  }
  const maxRegistersPerBranch = Math.max(0, ...Array.from(regCountByBranch.values()));
  const invoicesIssued = (invCountRes.rows as { cnt: number }[])[0]?.cnt ?? 0;

  return {
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      legalName: tenant.legalName,
      status: tenant.status,
      country: tenant.country,
      currency: tenant.currency,
      timezone: tenant.timezone,
      locale: tenant.locale,
      gstin: tenant.gstin,
      stateCode: tenant.stateCode,
      pricesIncludeTax: tenant.pricesIncludeTax,
      fiscalYearStartMonth: tenant.fiscalYearStartMonth,
      invoiceRounding: tenant.invoiceRounding,
      invoiceSeries: tenant.invoiceSeries,
      discountApprovalPercent: tenant.discountApprovalPercent,
      defaultInvoiceNotes: tenant.defaultInvoiceNotes,
      planCode,
      template: tenant.template,
      phone: tenant.phone,
      email: tenant.email,
      addressLine: tenant.addressLine,
      city: tenant.city,
      pincode: tenant.pincode,
      onboardingComplete: tenant.onboardingComplete,
      settingsVersion: tenant.settingsVersion,
      createdAt: tenant.createdAt.toISOString(),
      updatedAt: tenant.updatedAt.toISOString(),
    },
    appearance,
    branches: branchRows.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      stateCode: b.stateCode,
      timezone: b.timezone,
      address: b.address,
      isDefault: b.isDefault,
      status: b.status,
    })),
    registers: registerRows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      name: r.name,
      code: r.code,
      isActive: r.isActive,
      hasOpenShift: openShiftRegs.has(r.id),
    })),
    modules: normalizedModules,
    plan: {
      code: planCode,
      name: planDef.name,
      blurb: planDef.blurb,
      priceMonthly: planDef.priceMonthly,
      currency: planDef.currency,
      limits: planDef.limits,
    },
    planUsage: {
      branches: activeBranches,
      staff: activeStaff,
      maxRegistersPerBranch,
      invoicesIssued,
    },
    staff: staffRows.map((s) => ({
      ...s,
      joinedAt: s.joinedAt.toISOString(),
    })),
    roles: roleRows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      permissions: permsByRole.get(r.id) ?? [],
    })),
    taxClasses: taxRows.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      rate: t.rate,
      hsnSac: t.hsnSac,
      isDefault: t.isDefault,
      status: t.status,
    })),
    capabilities,
  };
}

export async function loadTenantSettingsAudit(tenantId: string, limit = 50) {
  const rows = await db
    .execute(sql`
      select id, actor_name, actor_type, action, entity_type, summary, metadata, created_at
      from audit_events
      where tenant_id = ${tenantId}
        and (
          action like 'platform.tenant.%'
          or action like 'settings.%'
          or action like 'module.%'
          or action like 'branch.%'
          or action like 'register.%'
        )
      order by created_at desc
      limit ${limit}
    `);
  return rows.rows as {
    id: string;
    actor_name: string;
    actor_type: string;
    action: string;
    entity_type: string;
    summary: string;
    metadata: Record<string, unknown> | null;
    created_at: string;
  }[];
}

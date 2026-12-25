import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, registers, taxClasses, tenants, tenantModules } from "@/db/schema";
import { MODULE_CODES, MODULES, PLANS, type ModuleCode, type PlanCode } from "@/lib/features";
import { ApiError } from "@/lib/errors";
import { STATE_CODES, validateGstin } from "@/lib/india";
import { requirePlatformTenantCapability, type PlatformTenantContext } from "@/lib/server/platform-context";
import { normalizeEmail } from "@/lib/services/tenancy";
import { writeAudit } from "@/lib/services/core";

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/* ----------------------------------------------------- business settings */

export async function updateBusinessSettingsAsPlatform(
  ctx: PlatformTenantContext,
  input: {
    name?: string;
    legalName?: string | null;
    addressLine?: string | null;
    city?: string | null;
    pincode?: string | null;
    phone?: string | null;
    email?: string | null;
    stateCode?: string;
    gstin?: string | null;
    pricesIncludeTax?: boolean;
    invoiceRounding?: "none" | "nearest";
    discountApprovalPercent?: string;
    invoiceSeries?: string;
    defaultInvoiceNotes?: string | null;
    reason?: string;
    expectedVersion?: number;
  },
): Promise<{ settingsVersion: number }> {
  requirePlatformTenantCapability(ctx, "settings.business.write");

  return db.transaction(async (tx) => {
    const rows = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const tenant = rows[0];
    if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");

    if (input.expectedVersion !== undefined && input.expectedVersion !== tenant.settingsVersion) {
      throw new ApiError(
        "DUPLICATE_REVIEWED",
        "Settings were updated by another user. Reload the page to review the latest values before saving.",
        { currentVersion: tenant.settingsVersion },
        409,
      );
    }

    const stateCode = input.stateCode ?? tenant.stateCode;
    if (!STATE_CODES.has(stateCode)) throw new ApiError("VALIDATION_ERROR", "Choose a valid GST state code");

    let gstin = tenant.gstin;
    if (input.gstin !== undefined) {
      if (!input.gstin || !input.gstin.trim()) gstin = null;
      else {
        const check = validateGstin(input.gstin);
        if (!check.ok) throw new ApiError("GSTIN_INVALID", check.reason, { field: "gstin" });
        if (check.stateCode !== stateCode) {
          throw new ApiError("GSTIN_INVALID", "GSTIN state code does not match the place of business", { field: "gstin" });
        }
        gstin = check.gstin;
      }
    } else if (gstin && input.stateCode && input.stateCode !== tenant.stateCode) {
      throw new ApiError("GSTIN_INVALID", "Clear or update the GSTIN when changing the place of business", { field: "gstin" });
    }

    if (input.discountApprovalPercent !== undefined) {
      const pct = Number(input.discountApprovalPercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        throw new ApiError("VALIDATION_ERROR", "Discount approval threshold must be between 0 and 100");
      }
    }

    const next = {
      name: input.name?.trim() || tenant.name,
      legalName: input.legalName !== undefined ? input.legalName?.trim() || null : tenant.legalName,
      addressLine: input.addressLine !== undefined ? input.addressLine?.trim() || null : tenant.addressLine,
      city: input.city !== undefined ? input.city?.trim() || null : tenant.city,
      pincode: input.pincode !== undefined ? input.pincode?.trim() || null : tenant.pincode,
      phone: input.phone !== undefined ? input.phone?.trim() || null : tenant.phone,
      email: input.email !== undefined ? normalizeEmail(input.email || "") || null : tenant.email,
      stateCode,
      gstin,
      pricesIncludeTax: input.pricesIncludeTax ?? tenant.pricesIncludeTax,
      invoiceRounding: input.invoiceRounding ?? tenant.invoiceRounding,
      discountApprovalPercent: input.discountApprovalPercent ?? tenant.discountApprovalPercent,
      invoiceSeries: input.invoiceSeries ?? tenant.invoiceSeries,
      defaultInvoiceNotes:
        input.defaultInvoiceNotes !== undefined ? input.defaultInvoiceNotes?.trim() || null : tenant.defaultInvoiceNotes,
    };

    const changedFields: string[] = [];
    const previousValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};
    (Object.keys(next) as (keyof typeof next)[]).forEach((key) => {
      if (String(next[key]) !== String(tenant[key])) {
        changedFields.push(key);
        previousValues[key] = tenant[key];
        newValues[key] = next[key];
      }
    });

    if (changedFields.length === 0) return { settingsVersion: tenant.settingsVersion };
    const nextVersion = tenant.settingsVersion + 1;

    await tx
      .update(tenants)
      .set({ ...next, settingsVersion: nextVersion, updatedAt: new Date() })
      .where(eq(tenants.id, ctx.tenantId));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.business.updated",
      entityType: "tenant",
      entityId: ctx.tenantId,
      summary: `Business settings updated by Super Admin: ${changedFields.join(", ")}${input.reason ? ` (${input.reason})` : ""}`,
      metadata: { changedFields, previousValues, newValues, reason: input.reason ?? null },
    });

    return { settingsVersion: nextVersion };
  });
}

/* ----------------------------------------------------- tax & system */

export async function updateTaxSettingsAsPlatform(
  ctx: PlatformTenantContext,
  input: {
    gstin?: string | null;
    stateCode?: string;
    pricesIncludeTax?: boolean;
    invoiceRounding?: "none" | "nearest";
    reason?: string;
    expectedVersion?: number;
  },
): Promise<{ settingsVersion: number }> {
  requirePlatformTenantCapability(ctx, "settings.tax.write");
  return updateBusinessSettingsAsPlatform(
    { ...ctx, capabilities: [...ctx.capabilities, "settings.business.write"] },
    {
      gstin: input.gstin,
      stateCode: input.stateCode,
      pricesIncludeTax: input.pricesIncludeTax,
      invoiceRounding: input.invoiceRounding,
      reason: input.reason,
      expectedVersion: input.expectedVersion,
    },
  );
}

export async function updateSystemSettingsAsPlatform(
  ctx: PlatformTenantContext,
  input: {
    timezone?: string;
    locale?: string;
    currency?: string;
    fiscalYearStartMonth?: number;
    reason?: string;
    expectedVersion?: number;
  },
): Promise<{ settingsVersion: number }> {
  requirePlatformTenantCapability(ctx, "settings.system.write");
  if (input.timezone && !validTimezone(input.timezone)) {
    throw new ApiError("VALIDATION_ERROR", "Unknown IANA timezone");
  }

  return db.transaction(async (tx) => {
    const rows = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const tenant = rows[0];
    if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");

    if (input.expectedVersion !== undefined && input.expectedVersion !== tenant.settingsVersion) {
      throw new ApiError("DUPLICATE_REVIEWED", "Settings changed by another user. Reload before saving.", {
        currentVersion: tenant.settingsVersion,
      }, 409);
    }

    const invCountRes = await tx.execute(sql`select count(*)::int as cnt from invoices where tenant_id = ${ctx.tenantId}`);
    const hasInvoices = ((invCountRes.rows as { cnt: number }[])[0]?.cnt ?? 0) > 0;
    if (hasInvoices && input.currency && input.currency !== tenant.currency) {
      throw new ApiError("NOT_ALLOWED", "Currency cannot be changed after invoices have been created.");
    }
    if (hasInvoices && input.fiscalYearStartMonth && input.fiscalYearStartMonth !== tenant.fiscalYearStartMonth) {
      throw new ApiError("NOT_ALLOWED", "Fiscal year start month cannot be changed after invoices exist.");
    }

    const next = {
      timezone: input.timezone ?? tenant.timezone,
      locale: input.locale ?? tenant.locale,
      currency: input.currency ? input.currency.toUpperCase() : tenant.currency,
      fiscalYearStartMonth: input.fiscalYearStartMonth ?? tenant.fiscalYearStartMonth,
    };

    const changedFields = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => String(next[k]) !== String(tenant[k]),
    );
    if (changedFields.length === 0) return { settingsVersion: tenant.settingsVersion };
    const nextVersion = tenant.settingsVersion + 1;

    await tx
      .update(tenants)
      .set({ ...next, settingsVersion: nextVersion, updatedAt: new Date() })
      .where(eq(tenants.id, ctx.tenantId));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.system.updated",
      entityType: "tenant",
      entityId: ctx.tenantId,
      summary: `System settings updated: ${changedFields.join(", ")}`,
      metadata: { changedFields, reason: input.reason ?? null },
    });

    return { settingsVersion: nextVersion };
  });
}

/* ----------------------------------------------------- modules & plan */

export async function setModuleEnabledAsPlatform(
  ctx: PlatformTenantContext,
  moduleCode: string,
  enabled: boolean,
  reason?: string,
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.modules.write");
  if (!(moduleCode in MODULES)) throw new ApiError("VALIDATION_ERROR", "Unknown module");
  const code = moduleCode as ModuleCode;
  const definition = MODULES[code];
  if (definition.core && !enabled) {
    throw new ApiError("MODULE_REQUIRED", `${definition.name} is a core module and cannot be disabled`);
  }

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ moduleCode: tenantModules.moduleCode, enabled: tenantModules.enabled })
      .from(tenantModules)
      .where(eq(tenantModules.tenantId, ctx.tenantId));
    const state = new Map(rows.map((r) => [r.moduleCode, r.enabled]));
    if (enabled) {
      const missing = definition.requires.filter((req) => !state.get(req));
      if (missing.length > 0) {
        throw new ApiError("MODULE_DEPENDENCY", "Enable the prerequisite module first", {
          requires: missing.map((m) => ({ code: m, name: MODULES[m].name })),
        });
      }
    } else {
      const dependents = MODULE_CODES.filter(
        (other) => other !== code && state.get(other) && MODULES[other].requires.includes(code),
      );
      if (dependents.length > 0) {
        throw new ApiError("MODULE_DEPENDENCY", "Disable the dependent module first", {
          dependents: dependents.map((m) => ({ code: m, name: MODULES[m].name })),
        });
      }
    }

    await tx
      .insert(tenantModules)
      .values({ tenantId: ctx.tenantId, moduleCode: code, enabled, updatedBy: ctx.userId })
      .onConflictDoUpdate({
        target: [tenantModules.tenantId, tenantModules.moduleCode],
        set: { enabled, updatedAt: new Date(), updatedBy: ctx.userId },
      });

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.module.updated",
      entityType: "tenant_module",
      summary: `${definition.name} ${enabled ? "enabled" : "disabled"} by Super Admin`,
      metadata: { module: code, enabled, reason: reason ?? null },
    });
  });
}

export async function updateTenantPlanAsPlatform(
  ctx: PlatformTenantContext,
  input: { planCode: PlanCode; reason: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.plan.write");
  const targetPlan = PLANS[input.planCode];
  if (!targetPlan) throw new ApiError("VALIDATION_ERROR", "Unknown plan code");

  await db.transaction(async (tx) => {
    const rows = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const tenant = rows[0];
    if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");

    const usageRes = await tx.execute(sql`
      select
        (select count(*)::int from branches where tenant_id = ${ctx.tenantId} and status = 'active') as branches,
        (select count(*)::int from memberships where tenant_id = ${ctx.tenantId} and status = 'active') as staff,
        coalesce((select max(cnt)::int from (select count(*)::int as cnt from registers where tenant_id = ${ctx.tenantId} and is_active = true group by branch_id) x), 0) as max_registers
    `);
    const usage = (usageRes.rows as { branches: number; staff: number; max_registers: number }[])[0];

    const conflicts: string[] = [];
    if (usage.branches > targetPlan.limits.branches) {
      conflicts.push(`Active branches (${usage.branches}) exceed ${targetPlan.name} limit (${targetPlan.limits.branches}).`);
    }
    if (usage.staff > targetPlan.limits.staff) {
      conflicts.push(`Active staff (${usage.staff}) exceed ${targetPlan.name} limit (${targetPlan.limits.staff}).`);
    }
    if (usage.max_registers > targetPlan.limits.registersPerBranch) {
      conflicts.push(`Counters in a branch (${usage.max_registers}) exceed ${targetPlan.name} limit (${targetPlan.limits.registersPerBranch}).`);
    }
    if (conflicts.length > 0) {
      throw new ApiError("LIMIT_REACHED", `Cannot switch to ${targetPlan.name}: ${conflicts.join(" ")}`, { conflicts });
    }

    if (tenant.planCode === input.planCode) return;

    await tx
      .update(tenants)
      .set({ planCode: input.planCode, settingsVersion: tenant.settingsVersion + 1, updatedAt: new Date() })
      .where(eq(tenants.id, ctx.tenantId));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.plan.updated",
      entityType: "tenant",
      entityId: ctx.tenantId,
      summary: `Plan changed from ${tenant.planCode} to ${input.planCode}: ${input.reason}`,
      metadata: { previousPlan: tenant.planCode, newPlan: input.planCode, reason: input.reason },
    });
  });
}

/* ----------------------------------------------------- branches & registers */

export async function createBranchAsPlatform(
  ctx: PlatformTenantContext,
  input: { name: string; stateCode: string; code?: string | null; address?: string | null; timezone?: string | null; isDefault?: boolean },
): Promise<{ id: string; code: string }> {
  requirePlatformTenantCapability(ctx, "settings.branches.write");
  if (!STATE_CODES.has(input.stateCode)) throw new ApiError("VALIDATION_ERROR", "Choose a valid GST state code");
  const timezone = input.timezone?.trim() || ctx.timezone;
  if (!validTimezone(timezone)) throw new ApiError("VALIDATION_ERROR", "Unknown IANA timezone");

  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: branches.id, code: branches.code, status: branches.status }).from(branches).where(eq(branches.tenantId, ctx.tenantId));
    const activeCount = existing.filter((b) => b.status === "active").length;
    const plan = PLANS[(ctx.planCode as PlanCode) in PLANS ? (ctx.planCode as PlanCode) : "starter"];
    if (activeCount >= plan.limits.branches) {
      throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows ${plan.limits.branches} active branches.`);
    }
    const code = (input.code?.trim().toUpperCase() || `BR${existing.length + 1}`).slice(0, 8);
    if (existing.some((b) => b.code === code)) throw new ApiError("VALIDATION_ERROR", "Branch code already exists");

    if (input.isDefault) {
      await tx.update(branches).set({ isDefault: false }).where(eq(branches.tenantId, ctx.tenantId));
    }

    const inserted = await tx
      .insert(branches)
      .values({
        tenantId: ctx.tenantId,
        name: input.name.trim(),
        code,
        stateCode: input.stateCode,
        timezone,
        address: input.address?.trim() || null,
        isDefault: Boolean(input.isDefault),
      })
      .returning({ id: branches.id, code: branches.code });

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      branchId: inserted[0].id,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.branch.created",
      entityType: "branch",
      entityId: inserted[0].id,
      summary: `Branch '${input.name.trim()}' created by Super Admin`,
      metadata: { code, stateCode: input.stateCode },
    });

    return { id: inserted[0].id, code: inserted[0].code };
  });
}

export async function updateBranchAsPlatform(
  ctx: PlatformTenantContext,
  branchId: string,
  input: { name?: string; code?: string; stateCode?: string; address?: string | null; timezone?: string; isDefault?: boolean; status?: "active" | "archived"; reason?: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.branches.write");
  if (input.stateCode && !STATE_CODES.has(input.stateCode)) {
    throw new ApiError("VALIDATION_ERROR", "Choose a valid GST state code");
  }
  if (input.timezone && !validTimezone(input.timezone)) {
    throw new ApiError("VALIDATION_ERROR", "Unknown IANA timezone");
  }

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, ctx.tenantId), eq(branches.id, branchId)))
      .limit(1)
      .for("update");
    const branch = rows[0];
    if (!branch) throw new ApiError("NOT_FOUND", "Branch not found for this business.");

    if (input.status === "archived" && branch.status === "active") {
      const cntRes = await tx.execute(sql`select count(*)::int as cnt from branches where tenant_id = ${ctx.tenantId} and status = 'active'`);
      const activeCount = (cntRes.rows as { cnt: number }[])[0]?.cnt ?? 0;
      if (activeCount <= 1) {
        throw new ApiError("NOT_ALLOWED", "Cannot deactivate the last active branch.");
      }
      const openShiftRes = await tx.execute(sql`select count(*)::int as cnt from shifts where tenant_id = ${ctx.tenantId} and branch_id = ${branchId} and status = 'open'`);
      if (((openShiftRes.rows as { cnt: number }[])[0]?.cnt ?? 0) > 0) {
        throw new ApiError("SHIFT_REQUIRED", "Close all open register shifts before archiving this branch.");
      }
    }

    if (input.isDefault) {
      await tx.update(branches).set({ isDefault: false }).where(eq(branches.tenantId, ctx.tenantId));
    }

    await tx
      .update(branches)
      .set({
        name: input.name?.trim() || branch.name,
        code: input.code?.trim().toUpperCase() || branch.code,
        stateCode: input.stateCode ?? branch.stateCode,
        address: input.address !== undefined ? input.address?.trim() || null : branch.address,
        timezone: input.timezone ?? branch.timezone,
        isDefault: input.isDefault ?? branch.isDefault,
        status: input.status ?? branch.status,
      })
      .where(and(eq(branches.tenantId, ctx.tenantId), eq(branches.id, branchId)));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      branchId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.branch.updated",
      entityType: "branch",
      entityId: branchId,
      summary: `Branch '${input.name?.trim() || branch.name}' updated by Super Admin`,
      metadata: { reason: input.reason ?? null, status: input.status ?? branch.status },
    });
  });
}

export async function createRegisterAsPlatform(
  ctx: PlatformTenantContext,
  input: { branchId: string; name: string; code?: string | null },
): Promise<{ id: string; code: string }> {
  requirePlatformTenantCapability(ctx, "settings.branches.write");
  return db.transaction(async (tx) => {
    const branchRows = await tx
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.tenantId, ctx.tenantId), eq(branches.id, input.branchId), eq(branches.status, "active")))
      .limit(1);
    if (!branchRows[0]) throw new ApiError("NOT_FOUND", "Active branch not found for this business.");

    const existing = await tx
      .select({ id: registers.id, code: registers.code, isActive: registers.isActive })
      .from(registers)
      .where(and(eq(registers.tenantId, ctx.tenantId), eq(registers.branchId, input.branchId)));
    const activeCount = existing.filter((r) => r.isActive).length;
    const plan = PLANS[(ctx.planCode as PlanCode) in PLANS ? (ctx.planCode as PlanCode) : "starter"];
    if (activeCount >= plan.limits.registersPerBranch) {
      throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows ${plan.limits.registersPerBranch} active registers per branch.`);
    }

    const code = (input.code?.trim().toUpperCase() || `C${existing.length + 1}`).slice(0, 8);
    if (existing.some((r) => r.code === code)) throw new ApiError("VALIDATION_ERROR", "Register code already exists in this branch.");

    const inserted = await tx
      .insert(registers)
      .values({ tenantId: ctx.tenantId, branchId: input.branchId, name: input.name.trim(), code })
      .returning({ id: registers.id, code: registers.code });

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      branchId: input.branchId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.register.created",
      entityType: "register",
      entityId: inserted[0].id,
      summary: `Counter '${input.name.trim()}' created by Super Admin`,
      metadata: { code, branchId: input.branchId },
    });

    return { id: inserted[0].id, code: inserted[0].code };
  });
}

export async function updateRegisterAsPlatform(
  ctx: PlatformTenantContext,
  registerId: string,
  input: { name?: string; code?: string; isActive?: boolean; reason?: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.branches.write");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(registers)
      .where(and(eq(registers.tenantId, ctx.tenantId), eq(registers.id, registerId)))
      .limit(1)
      .for("update");
    const reg = rows[0];
    if (!reg) throw new ApiError("NOT_FOUND", "Counter not found for this business.");

    if (input.isActive === false && reg.isActive) {
      const shiftRes = await tx.execute(sql`select count(*)::int as cnt from shifts where tenant_id = ${ctx.tenantId} and register_id = ${registerId} and status = 'open'`);
      if (((shiftRes.rows as { cnt: number }[])[0]?.cnt ?? 0) > 0) {
        throw new ApiError("NOT_ALLOWED", "Close the open shift on this counter before deactivating it.");
      }
    }

    await tx
      .update(registers)
      .set({
        name: input.name?.trim() || reg.name,
        code: input.code?.trim().toUpperCase() || reg.code,
        isActive: input.isActive ?? reg.isActive,
      })
      .where(and(eq(registers.tenantId, ctx.tenantId), eq(registers.id, registerId)));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      branchId: reg.branchId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.register.updated",
      entityType: "register",
      entityId: registerId,
      summary: `Counter '${input.name?.trim() || reg.name}' updated by Super Admin`,
      metadata: { reason: input.reason ?? null, isActive: input.isActive ?? reg.isActive },
    });
  });
}

/* ----------------------------------------------------- tax classes */

export async function createTaxClassAsPlatform(
  ctx: PlatformTenantContext,
  input: { name: string; kind: "gst" | "exempt" | "nil" | "non_gst"; rate: string; hsnSac?: string | null; isDefault?: boolean },
): Promise<{ id: string }> {
  requirePlatformTenantCapability(ctx, "settings.tax.write");
  const rateNum = Number(input.rate);
  if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
    throw new ApiError("VALIDATION_ERROR", "Tax rate must be between 0 and 100");
  }
  return db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx.update(taxClasses).set({ isDefault: false }).where(eq(taxClasses.tenantId, ctx.tenantId));
    }
    const inserted = await tx
      .insert(taxClasses)
      .values({
        tenantId: ctx.tenantId,
        name: input.name.trim(),
        kind: input.kind,
        rate: input.rate,
        hsnSac: input.hsnSac?.trim() || null,
        isDefault: Boolean(input.isDefault),
        status: "active",
      })
      .returning({ id: taxClasses.id });

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.tax.created",
      entityType: "tax_class",
      entityId: inserted[0].id,
      summary: `Tax class '${input.name.trim()}' (${input.rate}%) created`,
      metadata: { kind: input.kind, rate: input.rate },
    });
    return { id: inserted[0].id };
  });
}

export async function updateTaxClassAsPlatform(
  ctx: PlatformTenantContext,
  taxClassId: string,
  input: { name?: string; hsnSac?: string | null; isDefault?: boolean; status?: "active" | "archived"; reason?: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.tax.write");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(taxClasses)
      .where(and(eq(taxClasses.tenantId, ctx.tenantId), eq(taxClasses.id, taxClassId)))
      .limit(1);
    const tc = rows[0];
    if (!tc) throw new ApiError("NOT_FOUND", "Tax class not found for this business.");
    if (input.isDefault) {
      await tx.update(taxClasses).set({ isDefault: false }).where(eq(taxClasses.tenantId, ctx.tenantId));
    }
    await tx
      .update(taxClasses)
      .set({
        name: input.name?.trim() || tc.name,
        hsnSac: input.hsnSac !== undefined ? input.hsnSac?.trim() || null : tc.hsnSac,
        isDefault: input.isDefault ?? tc.isDefault,
        status: input.status ?? tc.status,
      })
      .where(and(eq(taxClasses.tenantId, ctx.tenantId), eq(taxClasses.id, taxClassId)));

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.tax.updated",
      entityType: "tax_class",
      entityId: taxClassId,
      summary: `Tax class '${input.name?.trim() || tc.name}' updated`,
      metadata: { status: input.status ?? tc.status, reason: input.reason ?? null },
    });
  });
}

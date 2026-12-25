import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  branches,
  categories,
  fiscalPeriods,
  memberships,
  numberSequences,
  registers,
  rolePermissions,
  roles,
  taxClasses,
  tenants,
  tenantModules,
  users,
} from "@/db/schema";
import {
  ACTIVE_ROLE_TEMPLATES,
  MODULE_CODES,
  MODULES,
  PLANS,
  ROLE_TEMPLATES,
  TEMPLATES,
  type ModuleCode,
  type PlanCode,
  type TemplateCode,
} from "@/lib/features";
import { ApiError } from "@/lib/errors";
import { fiscalYearFor, monthlyPeriods, isValidDateString, todayInTz } from "@/lib/dates";
import { STATE_CODES, validateGstin } from "@/lib/india";
import { requirePermission } from "@/lib/guards";
import { hashPassword, verifyPassword } from "@/lib/server/password";
import { SYSTEM_ACCOUNTS, TAX_CLASS_SEED, nextDocumentNumber, postJournal, writeAudit } from "@/lib/services/core";
import type { Tx } from "@/lib/services/core";
import type { Actor } from "@/lib/actor";

export const SUPPORTED_COUNTRIES = [{ code: "IN", name: "India" }] as const;
export const SUPPORTED_CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "SGD", "LKR", "NPR", "BDT"] as const;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------- accounts/auth */

export async function registerAccount(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ id: string; name: string; email: string; isPlatformAdmin: boolean }> {
  const email = normalizeEmail(input.email);
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) throw new ApiError("EMAIL_TAKEN");
  const inserted = await db
    .insert(users)
    .values({ email, name: input.name.trim(), passwordHash: hashPassword(input.password) })
    .returning({ id: users.id, name: users.name, email: users.email, isPlatformAdmin: users.isPlatformAdmin });
  return inserted[0];
}

export async function authenticate(input: {
  email: string;
  password: string;
}): Promise<{ id: string; name: string; email: string; isPlatformAdmin: boolean }> {
  const email = normalizeEmail(input.email);
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  // Constant-ish work even for unknown emails to avoid trivial user enumeration timing.
  const stored = user?.passwordHash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA";
  const ok = verifyPassword(input.password, stored);
  if (!user || !ok) throw new ApiError("INVALID_CREDENTIALS");
  if (user.disabledAt) throw new ApiError("ACCOUNT_DISABLED");
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  return { id: user.id, name: user.name, email: user.email, isPlatformAdmin: user.isPlatformAdmin };
}

export async function listMembershipsForUser(userId: string) {
  return db
    .select({
      tenantId: tenants.id,
      slug: tenants.slug,
      name: tenants.name,
      status: tenants.status,
      planCode: tenants.planCode,
      template: tenants.template,
      currency: tenants.currency,
      roleName: roles.name,
      roleCode: roles.code,
    })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active")))
    .orderBy(tenants.name);
}

/* ----------------------------------------------------------------- onboarding */

export interface CreateTenantInput {
  name: string;
  legalName?: string | null;
  template: string;
  country?: string;
  stateCode: string;
  gstin?: string | null;
  pricesIncludeTax?: boolean;
  currency?: string;
  timezone?: string;
  phone?: string | null;
  email?: string | null;
  addressLine?: string | null;
  city?: string | null;
  pincode?: string | null;
  branchName?: string | null;
  registerName?: string | null;
  planCode?: string;
  /** Internal/test-only explicit workspace slug. Never accepted from the public API schema. */
  slugHint?: string | null;
}

function slugBase(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return base || "business";
}

async function allocateSlug(tenantSlugBase: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `${tenantSlugBase}-${randomBytes(3).toString("hex").slice(0, 4)}`;
    const existing = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, candidate)).limit(1);
    if (existing.length === 0) return candidate;
  }
  throw new ApiError("INTERNAL_ERROR", "Could not allocate a workspace URL");
}

/** Atomically create a tenant, owner membership, roles, modules, branch, register, chart and periods. */
export async function createTenant(
  owner: { id: string; name: string; email: string },
  input: CreateTenantInput,
  clientRequestId?: string | null,
): Promise<{ tenantId: string; slug: string; name: string; replayed: boolean; modules: string[] }> {
  if (clientRequestId) {
    const existing = await db
      .select({ id: tenants.id, slug: tenants.slug, name: tenants.name })
      .from(tenants)
      .where(and(eq(tenants.clientRequestId, clientRequestId), eq(tenants.ownerUserId, owner.id)))
      .limit(1);
    if (existing[0]) {
      const mods = await db
        .select({ code: tenantModules.moduleCode })
        .from(tenantModules)
        .where(and(eq(tenantModules.tenantId, existing[0].id), eq(tenantModules.enabled, true)));
      return {
        tenantId: existing[0].id,
        slug: existing[0].slug,
        name: existing[0].name,
        replayed: true,
        modules: mods.map((m) => m.code),
      };
    }
  }

  const name = input.name.trim();
  if (name.length < 2) throw new ApiError("VALIDATION_ERROR", "Business name is too short");
  const country = input.country ?? "IN";
  if (country !== "IN") {
    throw new ApiError("VALIDATION_ERROR", "India is the only tax pack available in this release");
  }
  const templateCode = (input.template in TEMPLATES ? input.template : null) as TemplateCode | null;
  if (!templateCode) throw new ApiError("VALIDATION_ERROR", "Unknown business template");
  const template = TEMPLATES[templateCode];

  const currency = (input.currency ?? "INR").toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(currency as (typeof SUPPORTED_CURRENCIES)[number])) {
    throw new ApiError("VALIDATION_ERROR", "Unsupported currency");
  }
  const timezone = input.timezone ?? "Asia/Kolkata";
  if (!validTimezone(timezone)) throw new ApiError("VALIDATION_ERROR", "Unknown IANA timezone");

  const stateCode = input.stateCode?.trim() ?? "";
  if (!STATE_CODES.has(stateCode)) throw new ApiError("VALIDATION_ERROR", "Choose a valid GST state code");
  let gstin: string | null = null;
  if (input.gstin && input.gstin.trim()) {
    const check = validateGstin(input.gstin);
    if (!check.ok) throw new ApiError("GSTIN_INVALID", check.reason, { field: "gstin" });
    if (check.stateCode !== stateCode) {
      throw new ApiError("GSTIN_INVALID", "GSTIN state code does not match the place of business", { field: "gstin" });
    }
    gstin = check.gstin;
  }

  const planCode = (input.planCode && input.planCode in PLANS ? input.planCode : "starter") as PlanCode;
  const slugHint = input.slugHint?.trim() ?? "";
  let slug: string;
  if (slugHint) {
    if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slugHint)) throw new ApiError("VALIDATION_ERROR", "Invalid workspace slug");
    const taken = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slugHint)).limit(1);
    if (taken.length) throw new ApiError("EMAIL_TAKEN", "Workspace slug already exists");
    slug = slugHint;
  } else {
    slug = await allocateSlug(slugBase(name));
  }

  const businessDate = todayInTz(timezone);
  const fy = fiscalYearFor(businessDate, 4);
  const defaultTaxName = templateCode === "retail" || templateCode === "food_service" ? "GST 5%" : "GST 18%";
  const modules: ModuleCode[] = Array.from(new Set<ModuleCode>([...template.modules, "invoices", "reports"]));

  try {
    return await db.transaction(async (tx) => {
      const tenantRows = await tx
        .insert(tenants)
        .values({
          slug,
          name,
          legalName: input.legalName?.trim() || name,
          country,
          currency,
          timezone,
          stateCode,
          gstin,
          pricesIncludeTax: input.pricesIncludeTax ?? false,
          fiscalYearStartMonth: 4,
          planCode,
          template: templateCode,
          industryLabel: template.industryLabel,
          phone: input.phone?.trim() || null,
          email: input.email?.trim().toLowerCase() || null,
          addressLine: input.addressLine?.trim() || null,
          city: input.city?.trim() || null,
          pincode: input.pincode?.trim() || null,
          ownerUserId: owner.id,
          onboardingComplete: false,
          clientRequestId: clientRequestId ?? null,
        })
        .returning({ id: tenants.id });
      const tenantId = tenantRows[0].id;

      const roleIds = new Map<string, string>();
      for (const code of ACTIVE_ROLE_TEMPLATES) {
        const templateRole = ROLE_TEMPLATES[code];
        const insertedRole = await tx
          .insert(roles)
          .values({ tenantId, code, name: templateRole.name })
          .returning({ id: roles.id });
        roleIds.set(code, insertedRole[0].id);
        if (templateRole.permissions.length > 0) {
          await tx.insert(rolePermissions).values(
            templateRole.permissions.map((permission) => ({
              tenantId,
              roleId: insertedRole[0].id,
              permission,
              effect: "allow",
            })),
          );
        }
      }

      await tx.insert(tenantModules).values(
        MODULE_CODES.map((code) => ({ tenantId, moduleCode: code, enabled: modules.includes(code) })),
      );

      const defaultTax = await tx
        .insert(taxClasses)
        .values(
          TAX_CLASS_SEED.map((t) => ({
            tenantId,
            name: t.name,
            kind: t.kind,
            rate: t.rate,
            hsnSac: null,
            isDefault: t.name === defaultTaxName,
          })),
        )
        .returning({ id: taxClasses.id, name: taxClasses.name });
      const defaultTaxId = defaultTax.find((t) => t.name === defaultTaxName)?.id ?? defaultTax[0].id;

      await tx.insert(categories).values({ tenantId, name: "General", sortOrder: 0 });

      const branchRows = await tx
        .insert(branches)
        .values({
          tenantId,
          name: input.branchName?.trim() || "Main branch",
          code: "HO",
          stateCode,
          timezone,
          address: [input.addressLine, input.city, input.pincode].filter(Boolean).join(", ") || null,
          isDefault: true,
        })
        .returning({ id: branches.id });
      const branchId = branchRows[0].id;

      await tx.insert(registers).values({
        tenantId,
        branchId,
        name: input.registerName?.trim() || "Counter 1",
        code: "C1",
      });

      await tx.insert(accounts).values(
        SYSTEM_ACCOUNTS.map((a) => ({
          tenantId,
          code: a.code,
          name: a.name,
          type: a.type,
          normalSide: a.normalSide,
          systemCode: a.systemCode,
        })),
      );

      await tx.insert(fiscalPeriods).values(
        monthlyPeriods(businessDate, 4).map((p) => ({
          tenantId,
          name: p.name,
          startsOn: p.start,
          endsOn: p.end,
        })),
      );

      await tx.insert(numberSequences).values(
        ["INV", "BOS", "CN", "GRN", "PBILL"].map((docType) => ({
          tenantId,
          docType,
          series: docType.toUpperCase(),
          fiscalYear: fy.label,
          nextNumber: 0,
        })),
      );

      await tx.insert(memberships).values({
        tenantId,
        userId: owner.id,
        roleId: roleIds.get("owner") as string,
      });

      await tx.update(tenants).set({ onboardingComplete: true, updatedAt: new Date() }).where(eq(tenants.id, tenantId));

      await writeAudit(tx, {
        tenantId,
        actorUserId: owner.id,
        actorName: owner.name,
        action: "tenant.created",
        entityType: "tenant",
        entityId: tenantId,
        summary: `Business workspace '${name}' created from template ${template.name}`,
        metadata: { template: templateCode, planCode, modules, gstRegistered: Boolean(gstin), defaultTaxId },
      });

      return { tenantId, slug, name, replayed: false, modules };
    });
  } catch (error) {
    const pg = error as { code?: string };
    if (pg?.code === "23505" && clientRequestId) {
      const existing = await db
        .select({ id: tenants.id, slug: tenants.slug, name: tenants.name })
        .from(tenants)
        .where(eq(tenants.clientRequestId, clientRequestId))
        .limit(1);
      if (existing[0]) {
        return { tenantId: existing[0].id, slug: existing[0].slug, name: existing[0].name, replayed: true, modules };
      }
    }
    throw error;
  }
}

/* ------------------------------------------------------------------- settings */

export interface BusinessSettingsInput {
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
}

export async function updateBusinessSettings(actor: Actor, input: BusinessSettingsInput): Promise<void> {
  requirePermission(actor, "settings.write");
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1).for("update");
    const tenant = rows[0];
    if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");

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
    if (input.invoiceSeries !== undefined && !/^[A-Z0-9]{2,6}$/.test(input.invoiceSeries)) {
      throw new ApiError("VALIDATION_ERROR", "Invoice series must be 2-6 uppercase letters/digits");
    }

    const changes: string[] = [];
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
    (Object.keys(next) as (keyof typeof next)[]).forEach((key) => {
      if (String(next[key]) !== String(tenant[key])) changes.push(key);
    });
    if (changes.length === 0) return;

    await tx
      .update(tenants)
      .set({ ...next, settingsVersion: tenant.settingsVersion + 1, updatedAt: new Date() })
      .where(eq(tenants.id, actor.tenantId));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "settings.business.updated",
      entityType: "tenant",
      entityId: actor.tenantId,
      summary: `Business settings updated: ${changes.join(", ")}`,
      metadata: { changed: changes },
    });
  });
}

export async function setModuleEnabled(actor: Actor, moduleCode: string, enabled: boolean): Promise<void> {
  requirePermission(actor, "settings.modules.write");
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
      .where(eq(tenantModules.tenantId, actor.tenantId));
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
      .values({ tenantId: actor.tenantId, moduleCode: code, enabled, updatedBy: actor.userId })
      .onConflictDoUpdate({
        target: [tenantModules.tenantId, tenantModules.moduleCode],
        set: { enabled, updatedAt: new Date(), updatedBy: actor.userId },
      });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: enabled ? "module.enabled" : "module.disabled",
      entityType: "tenant_module",
      summary: `${definition.name} ${enabled ? "enabled" : "disabled"}`,
      metadata: { module: code, enabled },
    });
  });
}

export async function createBranch(
  actor: Actor,
  input: { name: string; stateCode: string; code?: string | null; address?: string | null; timezone?: string | null },
): Promise<{ id: string; code: string }> {
  requirePermission(actor, "settings.write");
  if (!STATE_CODES.has(input.stateCode)) throw new ApiError("VALIDATION_ERROR", "Choose a valid GST state code");
  const timezone = input.timezone?.trim() || actor.timezone;
  if (!validTimezone(timezone)) throw new ApiError("VALIDATION_ERROR", "Unknown IANA timezone");
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: branches.id, code: branches.code }).from(branches).where(eq(branches.tenantId, actor.tenantId));
    const plan = PLANS[(actor.planCode as PlanCode) in PLANS ? (actor.planCode as PlanCode) : "starter"];
    if (existing.length >= plan.limits.branches) {
      throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows ${plan.limits.branches} branches`, {
        limit: plan.limits.branches,
        plan: plan.name,
      });
    }
    const code = (input.code?.trim().toUpperCase() || `BR${existing.length + 1}`).slice(0, 8);
    if (existing.some((b) => b.code === code)) throw new ApiError("VALIDATION_ERROR", "Branch code already exists");
    const inserted = await tx
      .insert(branches)
      .values({
        tenantId: actor.tenantId,
        name: input.name.trim(),
        code,
        stateCode: input.stateCode,
        timezone,
        address: input.address?.trim() || null,
      })
      .returning({ id: branches.id, code: branches.code });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: inserted[0].id,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "branch.created",
      entityType: "branch",
      entityId: inserted[0].id,
      summary: `Branch '${input.name.trim()}' created`,
      metadata: { code, stateCode: input.stateCode },
    });
    return { id: inserted[0].id, code: inserted[0].code };
  });
}

export async function createRegister(
  actor: Actor,
  input: { branchId: string; name: string; code?: string | null },
): Promise<{ id: string; code: string }> {
  requirePermission(actor, "settings.write");
  return db.transaction(async (tx) => {
    const branchRows = await tx
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.tenantId, actor.tenantId), eq(branches.id, input.branchId), eq(branches.status, "active")))
      .limit(1);
    if (!branchRows[0]) throw new ApiError("NOT_FOUND", "Branch not found");
    const existing = await tx
      .select({ id: registers.id, code: registers.code })
      .from(registers)
      .where(and(eq(registers.tenantId, actor.tenantId), eq(registers.branchId, input.branchId)));
    const plan = PLANS[(actor.planCode as PlanCode) in PLANS ? (actor.planCode as PlanCode) : "starter"];
    if (existing.length >= plan.limits.registersPerBranch) {
      throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows ${plan.limits.registersPerBranch} registers per branch`, {
        limit: plan.limits.registersPerBranch,
        plan: plan.name,
      });
    }
    const code = (input.code?.trim().toUpperCase() || `C${existing.length + 1}`).slice(0, 8);
    if (existing.some((r) => r.code === code)) throw new ApiError("VALIDATION_ERROR", "Register code already exists in this branch");
    const inserted = await tx
      .insert(registers)
      .values({ tenantId: actor.tenantId, branchId: input.branchId, name: input.name.trim(), code })
      .returning({ id: registers.id, code: registers.code });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: input.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "register.created",
      entityType: "register",
      entityId: inserted[0].id,
      summary: `Register '${input.name.trim()}' created`,
      metadata: { code, branchId: input.branchId },
    });
    return { id: inserted[0].id, code: inserted[0].code };
  });
}

/* -------------------------------------------------------------------- platform */

export async function setTenantStatus(
  admin: { id: string; name: string; isPlatformAdmin: boolean },
  input: { tenantId: string; action: "suspend" | "reactivate"; reason?: string | null },
): Promise<{ status: string }> {
  if (!admin.isPlatformAdmin) throw new ApiError("FORBIDDEN", "Platform administrators only");
  const reason = input.reason?.trim() ?? "";
  if (input.action === "suspend" && reason.length < 5) {
    throw new ApiError("VALIDATION_ERROR", "A written reason is required to suspend a business");
  }
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    const tenant = rows[0];
    if (!tenant) throw new ApiError("NOT_FOUND", "Business not found");
    const status = input.action === "suspend" ? "suspended" : "active";
    await tx
      .update(tenants)
      .set({
        status,
        suspendedReason: status === "suspended" ? reason : null,
        suspendedAt: status === "suspended" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, tenant.id));
    await writeAudit(tx, {
      tenantId: tenant.id,
      actorUserId: admin.id,
      actorName: admin.name,
      actorType: "platform",
      action: status === "suspended" ? "platform.tenant.suspended" : "platform.tenant.reactivated",
      entityType: "tenant",
      entityId: tenant.id,
      summary: `Tenant ${status} by platform admin${reason ? `: ${reason}` : ""}`,
      metadata: { previousStatus: tenant.status, status, reason: status === "suspended" ? reason : null },
    });
    return { status };
  });
}

/** Reference snapshot of platform-wide aggregate metrics (no tenant document browsing). */
export async function platformMetrics() {
  const res = await db.execute(sql`
    select
      (select count(*)::int from tenants) as tenant_count,
      (select count(*)::int from tenants where status = 'active') as active_tenants,
      (select count(*)::int from tenants where status = 'suspended') as suspended_tenants,
      (select count(*)::int from users) as user_count,
      (select count(*)::int from invoices where status = 'issued') as invoices_issued,
      (select count(*)::int from invoices where status = 'issued' and issued_at > now() - interval '30 days') as invoices_last_30d,
      (select count(*)::int from audit_events where created_at > now() - interval '24 hours') as audit_last_24h,
      (select count(*)::int from outbox_events where processed_at is null) as outbox_pending,
      (select count(*)::int from sessions where revoked_at is null and expires_at > now()) as active_sessions,
      (select count(*)::int from tenants where onboarding_complete = false) as onboarding_incomplete
  `);
  return (res.rows as Record<string, number>[])[0];
}

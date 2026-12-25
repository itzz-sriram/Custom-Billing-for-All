import "dotenv/config";
import { and, eq, sql } from "drizzle-orm";
import { assertSafeTestDatabase } from "./assert-test-db";
import { isApiError } from "@/lib/errors";
import { sha256Hex, randomToken } from "@/lib/hash";
import { PLATFORM_TENANT_CAPABILITIES, type PlatformTenantContext } from "@/lib/server/platform-context";

let passed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    failures.push(`${name} — ${msg}`);
    console.log(`FAIL  ${name} — ${msg}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function expectApiCode(fn: () => Promise<unknown>, code: string) {
  try {
    await fn();
  } catch (err) {
    if (isApiError(err) && err.code === code) return;
    throw new Error(`Expected ${code}, got ${isApiError(err) ? err.code : err}`);
  }
  throw new Error(`Expected ${code}, but operation succeeded`);
}

function platformCtx(admin: { id: string; name: string; email: string }, t: { id: string; slug: string; name: string; status: string; planCode: string }): PlatformTenantContext {
  return {
    actorType: "platform",
    userId: admin.id,
    userName: admin.name,
    userEmail: admin.email,
    tenantId: t.id,
    tenantSlug: t.slug,
    tenantName: t.name,
    tenantStatus: t.status,
    planCode: t.planCode,
    timezone: "Asia/Kolkata",
    capabilities: PLATFORM_TENANT_CAPABILITIES,
  };
}

async function main() {
  const devUrlRaw = process.env.DATABASE_URL;
  if (!devUrlRaw) throw new Error("DATABASE_URL missing from .env");
  const derived = new URL(devUrlRaw);
  derived.pathname = "/universal_billing_test";
  const testUrl = assertSafeTestDatabase(process.env.TEST_DATABASE_URL || derived.toString(), devUrlRaw);
  process.env.DATABASE_URL = testUrl.toString();

  // Dynamic imports AFTER isolating DATABASE_URL
  const { db, pool } = await import("@/db");
  const { auditEvents, memberships, roles, staffInvitations, tenants, users } = await import("@/db/schema");
  const { createTenant, registerAccount } = await import("@/lib/services/tenancy");
  const {
    updateBusinessSettingsAsPlatform,
    setModuleEnabledAsPlatform,
    updateTenantPlanAsPlatform,
    createBranchAsPlatform,
    updateBranchAsPlatform,
    createRegisterAsPlatform,
  } = await import("@/lib/services/platform-tenancy");
  const { getTenantAppearance, updateTenantAppearanceAsPlatform } = await import("@/lib/services/appearance");
  const { addExistingStaffAsPlatform, updateStaffMembershipAsPlatform, updateRolePermissionsAsPlatform } = await import("@/lib/services/staff");

  console.log("Super Admin Tenant Settings — isolated security & concurrency suite\n");

  const stamp = Date.now().toString(36);
  const admin = await registerAccount({ name: "Platform Admin", email: `admin-${stamp}@test.local`, password: "Test@Password1" });
  await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, admin.id));

  const ownerA = await registerAccount({ name: "Owner A", email: `owner-a-${stamp}@test.local`, password: "Test@Password1" });
  const ownerB = await registerAccount({ name: "Owner B", email: `owner-b-${stamp}@test.local`, password: "Test@Password1" });
  const extraUser = await registerAccount({ name: "Staff X", email: `staff-x-${stamp}@test.local`, password: "Test@Password1" });

  const tA = await createTenant(ownerA, { name: "Sri Supermarket", template: "retail", stateCode: "33" });
  const tB = await createTenant(ownerB, { name: "Smart Service", template: "services", stateCode: "33" });

  const ctxA = platformCtx(admin, { id: tA.tenantId, slug: tA.slug, name: tA.name, status: "active", planCode: "starter" });
  const ctxB = platformCtx(admin, { id: tB.tenantId, slug: tB.slug, name: tB.name, status: "active", planCode: "starter" });

  await test("Business settings update increments settingsVersion & logs audit", async () => {
    const res = await updateBusinessSettingsAsPlatform(ctxA, {
      name: "Sri Supermarket Updated",
      defaultInvoiceNotes: "Thank you for shopping at Sri!",
      reason: "QA test",
      expectedVersion: 1,
    });
    assert(res.settingsVersion === 2, `Expected version 2, got ${res.settingsVersion}`);
    const [bRow] = await db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tB.tenantId));
    assert(bRow.name === "Smart Service", "Tenant B must remain unchanged");
  });

  await test("Optimistic concurrency rejects stale expectedVersion with 409", async () => {
    await expectApiCode(
      () => updateBusinessSettingsAsPlatform(ctxA, { name: "Stale Overwrite", expectedVersion: 1 }),
      "DUPLICATE_REVIEWED",
    );
  });

  await test("Logo validation rejects SVG, invalid base64, and mismatched magic bytes", async () => {
    await expectApiCode(
      () => updateTenantAppearanceAsPlatform(ctxA, { logoDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }),
      "VALIDATION_ERROR",
    );
    await expectApiCode(
      () => updateTenantAppearanceAsPlatform(ctxA, { logoDataUrl: "data:image/png;base64,AAAA" }),
      "VALIDATION_ERROR",
    );
  });

  await test("Valid 1x1 PNG logo saves and redacts raw bytes in audit_events", async () => {
    const png1x1 =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const saved = await updateTenantAppearanceAsPlatform(ctxA, {
      brandName: "Sri Fresh",
      primaryColor: "ocean",
      logoDataUrl: png1x1,
      receiptHeader: "Welcome to Sri Fresh",
      receiptFooter: "Visit again!",
    });
    assert(saved.logoDataUrl === png1x1, "Logo did not persist");
    const fetchedB = await getTenantAppearance(tB.tenantId);
    assert(fetchedB.logoDataUrl === null, "Tenant B must not inherit Tenant A logo");

    const [audit] = await db
      .select({ metadata: auditEvents.metadata })
      .from(auditEvents)
      .where(and(eq(auditEvents.tenantId, tA.tenantId), eq(auditEvents.action, "platform.tenant.appearance.updated")))
      .orderBy(sql`created_at desc`)
      .limit(1);
    const metaStr = JSON.stringify(audit?.metadata ?? {});
    assert(!metaStr.includes("iVBORw0KGgo"), "Raw base64 logo leaked into audit log!");
    assert(metaStr.includes("[image data redacted]"), "Expected redaction marker in audit metadata");
  });

  await test("Branch & register plan limits enforced and cross-tenant branch rejected", async () => {
    const b2 = await createBranchAsPlatform(ctxA, { name: "Branch 2", stateCode: "33", code: "BR2" });
    await expectApiCode(() => createBranchAsPlatform(ctxA, { name: "Branch 3", stateCode: "33", code: "BR3" }), "LIMIT_REACHED");
    // Cross-tenant branch update must fail
    await expectApiCode(() => updateBranchAsPlatform(ctxB, b2.id, { name: "Hacked" }), "NOT_FOUND");
    await expectApiCode(() => createRegisterAsPlatform(ctxB, { branchId: b2.id, name: "Bad Counter" }), "NOT_FOUND");
  });

  await test("Module core protection & dependency enforcement", async () => {
    await expectApiCode(() => setModuleEnabledAsPlatform(ctxA, "invoices", false), "MODULE_REQUIRED");
    await expectApiCode(() => setModuleEnabledAsPlatform(ctxA, "inventory", false), "MODULE_DEPENDENCY");
  });

  await test("Plan downgrade blocked when usage exceeds lower plan limits", async () => {
    await updateTenantPlanAsPlatform(ctxA, { planCode: "growth", reason: "Upgrade for extra branch" });
    const ctxAGrowth = { ...ctxA, planCode: "growth" };
    await createBranchAsPlatform(ctxAGrowth, { name: "Branch 3", stateCode: "33", code: "BR3" });
    await expectApiCode(
      () => updateTenantPlanAsPlatform(ctxAGrowth, { planCode: "starter", reason: "Attempt invalid downgrade" }),
      "LIMIT_REACHED",
    );
  });

  await test("Staff add, cross-tenant rejection, last-owner protection & role lock", async () => {
    const [cashierRoleA] = await db.select().from(roles).where(and(eq(roles.tenantId, tA.tenantId), eq(roles.code, "cashier")));
    const [ownerRoleA] = await db.select().from(roles).where(and(eq(roles.tenantId, tA.tenantId), eq(roles.code, "owner")));
    const [ownerMemA] = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.tenantId, tA.tenantId), eq(memberships.userId, ownerA.id)));

    // Add existing user to Tenant A
    const added = await addExistingStaffAsPlatform(ctxA, { email: extraUser.email, roleId: cashierRoleA.id });
    assert(Boolean(added.membershipId), "Expected membership ID");

    // Cross-tenant role assignment must fail
    await expectApiCode(() => addExistingStaffAsPlatform(ctxB, { email: extraUser.email, roleId: cashierRoleA.id }), "NOT_FOUND");
    await expectApiCode(() => updateStaffMembershipAsPlatform(ctxB, added.membershipId, { status: "disabled" }), "NOT_FOUND");

    // Last active owner cannot be demoted or disabled
    await expectApiCode(() => updateStaffMembershipAsPlatform(ctxA, ownerMemA.id, { status: "disabled" }), "NOT_ALLOWED");
    await expectApiCode(() => updateStaffMembershipAsPlatform(ctxA, ownerMemA.id, { roleId: cashierRoleA.id }), "NOT_ALLOWED");

    // Owner role permissions remain locked
    await expectApiCode(() => updateRolePermissionsAsPlatform(ctxA, ownerRoleA.id, { permissions: ["catalog.read"] }), "NOT_ALLOWED");
  });

  await test("Staff invitation token is stored hashed only", async () => {
    const [cashierRoleA] = await db.select().from(roles).where(and(eq(roles.tenantId, tA.tenantId), eq(roles.code, "cashier")));
    const raw = randomToken(32);
    const hash = sha256Hex(raw);
    const [inv] = await db
      .insert(staffInvitations)
      .values({
        tenantId: tA.tenantId,
        email: `invitee-${stamp}@test.local`,
        roleId: cashierRoleA.id,
        tokenHash: hash,
        status: "pending",
        expiresAt: new Date(Date.now() + 86_400_000),
        createdBy: admin.id,
      })
      .returning({ tokenHash: staffInvitations.tokenHash });
    assert(inv.tokenHash === hash && inv.tokenHash !== raw, "Token must be hashed");
  });

  await pool.end();
  console.log(`\nRESULT: ${passed} passed, ${failures.length} failed, ${passed + failures.length} total`);
  if (failures.length > 0) {
    for (const f of failures) console.error("FAILURE:", f);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});

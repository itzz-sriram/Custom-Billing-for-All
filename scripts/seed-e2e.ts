import "dotenv/config";
import { eq } from "drizzle-orm";
import { assertSafeTestDatabase } from "./assert-test-db";

async function main() {
  const devUrlRaw = process.env.DATABASE_URL;
  if (!devUrlRaw) throw new Error("DATABASE_URL missing from .env");
  const derived = new URL(devUrlRaw);
  derived.pathname = "/universal_billing_test";
  const testUrl = assertSafeTestDatabase(process.env.TEST_DATABASE_URL || derived.toString(), devUrlRaw);
  process.env.DATABASE_URL = testUrl.toString();

  // Dynamic imports AFTER setting process.env.DATABASE_URL
  const { db, pool } = await import("@/db");
  const { tenants, users } = await import("@/db/schema");
  const { createTenant, registerAccount } = await import("@/lib/services/tenancy");

  const adminEmail = "e2e-admin@universalbilling.local";
  const adminPass = "E2e@Admin2026!";

  const existing = await db.select().from(users).where(eq(users.email, adminEmail)).limit(1);
  let adminId: string;
  let adminName: string;
  if (existing[0]) {
    adminId = existing[0].id;
    adminName = existing[0].name;
    await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, adminId));
  } else {
    const created = await registerAccount({ name: "E2E Super Admin", email: adminEmail, password: adminPass });
    adminId = created.id;
    adminName = created.name;
    await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, adminId));
  }

  const existingTenant = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.name, "E2E Demo Supermarket")).limit(1);
  if (!existingTenant[0]) {
    await createTenant(
      { id: adminId, name: adminName, email: adminEmail },
      { name: "E2E Demo Supermarket", template: "retail", stateCode: "33", city: "Chennai" },
    );
  }

  const existingRest = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.name, "E2E Royal Restaurant")).limit(1);
  if (!existingRest[0]) {
    await createTenant(
      { id: adminId, name: adminName, email: adminEmail },
      { name: "E2E Royal Restaurant", template: "food_service", stateCode: "33", city: "Coimbatore" },
    );
  }

  console.log("E2E fixtures ready strictly in universal_billing_test.");
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

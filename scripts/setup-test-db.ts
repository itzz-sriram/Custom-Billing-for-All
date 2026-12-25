import "dotenv/config";
import pg from "pg";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assertSafeTestDatabase } from "./assert-test-db";

async function main() {
  const devUrlRaw = process.env.DATABASE_URL;
  if (!devUrlRaw) {
    throw new Error("DATABASE_URL is required in .env to derive local PostgreSQL admin connection.");
  }

  // Derive isolated universal_billing_test URL if TEST_DATABASE_URL is not explicitly set
  const derived = new URL(devUrlRaw);
  derived.pathname = "/universal_billing_test";
  const testUrlRaw = process.env.TEST_DATABASE_URL || derived.toString();

  const testUrl = assertSafeTestDatabase(testUrlRaw, devUrlRaw);
  const testDbName = testUrl.pathname.replace(/^\//, "");

  // Connect to maintenance 'postgres' DB to create test DB if missing
  const adminUrl = new URL(testUrl.toString());
  adminUrl.pathname = "/postgres";
  const adminClient = new pg.Client({ connectionString: adminUrl.toString() });
  await adminClient.connect();
  try {
    const exists = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [testDbName]);
    if (!exists.rowCount) {
      await adminClient.query(`CREATE DATABASE "${testDbName}"`);
      console.log(`Created isolated test database: ${testDbName}`);
    } else {
      console.log(`Isolated test database already exists: ${testDbName}`);
    }
  } finally {
    await adminClient.end();
  }

  // Push baseline schema strictly to TEST_DATABASE_URL
  console.log("Applying Drizzle schema to isolated test database...");
  execSync("npx drizzle-kit push --force", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testUrl.toString() },
  });

  // Verify idempotent SQL migration applies cleanly on top of schema
  const migrationPath = resolve(process.cwd(), "drizzle/0001_super_admin_tenant_settings.sql");
  const migrationSql = readFileSync(migrationPath, "utf8");
  const testClient = new pg.Client({ connectionString: testUrl.toString() });
  await testClient.connect();
  try {
    await testClient.query(migrationSql);
    console.log("Verified idempotent migration: drizzle/0001_super_admin_tenant_settings.sql");
  } finally {
    await testClient.end();
  }

  // Apply DB integrity triggers & checks strictly on TEST_DATABASE_URL
  execSync("npx tsx scripts/db-integrity.ts", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testUrl.toString() },
  });

  console.log("Test database setup complete.");
}

main().catch((err) => {
  console.error("setup-test-db failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

import "dotenv/config";
import { execSync } from "node:child_process";
import { assertSafeTestDatabase } from "./assert-test-db";

const devUrlRaw = process.env.DATABASE_URL;
if (!devUrlRaw) throw new Error("DATABASE_URL missing from .env");

const derived = new URL(devUrlRaw);
derived.pathname = "/universal_billing_test";
const testUrlRaw = process.env.TEST_DATABASE_URL || derived.toString();
const testUrl = assertSafeTestDatabase(testUrlRaw, devUrlRaw);

console.log(`Running scripts/verify.ts strictly against isolated database: ${testUrl.pathname}`);
execSync("npx tsx scripts/verify.ts", {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: testUrl.toString(), UB_DISPOSABLE_TEST_DB: "1" },
});

/**
 * Safety guard for destructive/data-generating test scripts.
 * Refuses to run unless TEST_DATABASE_URL points to a distinct, explicitly disposable test database.
 */
export function assertSafeTestDatabase(testUrlRaw?: string, devUrlRaw?: string): URL {
  if (!testUrlRaw || !testUrlRaw.trim()) {
    throw new Error("TEST_DATABASE_URL is required for test scripts. Refusing to run against default DATABASE_URL.");
  }
  const testUrl = new URL(testUrlRaw.trim());
  const testDbName = testUrl.pathname.replace(/^\//, "");
  if (!testDbName || testDbName === "postgres" || testDbName === "app_db") {
    throw new Error(`Unsafe TEST_DATABASE_URL database '${testDbName}'. Use an isolated database like 'universal_billing_test'.`);
  }
  if (devUrlRaw && devUrlRaw.trim()) {
    const devUrl = new URL(devUrlRaw.trim());
    if (devUrl.host === testUrl.host && devUrl.pathname === testUrl.pathname) {
      throw new Error("TEST_DATABASE_URL matches active DATABASE_URL. Refusing destructive operation.");
    }
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run disposable test database scripts when NODE_ENV=production.");
  }
  return testUrl;
}

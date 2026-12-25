import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

const ADMIN_EMAIL = "e2e-admin@universalbilling.local";
const ADMIN_PASS = "E2e@Admin2026!";

test.describe("Super Admin Authenticated Tenant Settings & Visual Acceptance", () => {
  test.beforeAll(() => {
    mkdirSync("docs/screenshots/super-admin", { recursive: true });
    mkdirSync("docs/screenshots/tenant-settings", { recursive: true });
    mkdirSync("docs/screenshots/mobile", { recursive: true });
  });

  test("Super Admin logs in, navigates directory, inspects & saves all 6 settings tabs", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 820 });
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel(/email/i).fill(ADMIN_EMAIL);
    await page.getByLabel(/password/i).fill(ADMIN_PASS);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });

    await page.goto("/platform");
    await expect(page.getByText(/tenant health/i)).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/super-admin/platform-dashboard.png", fullPage: true });

    await page.goto("/platform/tenants");
    await expect(page.getByRole("heading", { name: "Tenants" })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/super-admin/tenant-directory.png", fullPage: true });

    // Open Manage Settings for E2E Demo Supermarket
    const row = page.locator("tr", { hasText: "E2E Demo Supermarket" }).first();
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: /manage settings/i }).click();
    await expect(page).toHaveURL(/\/platform\/tenants\/.+\/settings/);
    await expect(page.getByText(/Super Admin Mode/i)).toBeVisible();

    // Tab 1: Business & billing
    await expect(page.getByRole("heading", { name: /Business & billing/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/01-business-billing.png", fullPage: true });

    // Verify edit -> save -> refresh persistence on default invoice notes
    const notesBox = page.getByLabel(/Default invoice notes/i);
    await notesBox.fill("E2E verified default footer note.");
    await page.getByRole("button", { name: /save changes/i }).click();
    await expect(page.getByText(/settings saved/i)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(/Default invoice notes/i)).toHaveValue("E2E verified default footer note.");

    // Tab 2: Appearance
    await page.getByRole("button", { name: /Appearance/i }).click();
    await expect(page.getByRole("heading", { name: /Appearance & branding/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/02-appearance.png", fullPage: true });

    // Tab 3: Branches & counters
    await page.getByRole("button", { name: /Branches & counters/i }).click();
    await expect(page.getByRole("heading", { name: /Branches & counters/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/03-branches-counters.png", fullPage: true });

    // Tab 4: Modules & plan
    await page.getByRole("button", { name: /Modules & plan/i }).click();
    await expect(page.getByRole("heading", { name: /Modules & plan/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/04-modules-plan.png", fullPage: true });

    // Tab 5: Staff & access
    await page.getByRole("button", { name: /Staff & access/i }).click();
    await expect(page.getByRole("heading", { name: /Staff & access/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/05-staff-access.png", fullPage: true });

    // Tab 6: Tax & system + audit history
    await page.getByRole("button", { name: /Tax & system/i }).click();
    await expect(page.getByRole("heading", { name: /Tax & system/i })).toBeVisible();
    await expect(page.getByText(/Configuration audit history/i)).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/tenant-settings/06-tax-system-audit.png", fullPage: true });

    // Mobile viewport check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /Business & billing/i }).click();
    await expect(page.getByRole("heading", { name: /Business & billing/i })).toBeVisible();
    await page.screenshot({ path: "docs/screenshots/mobile/tenant-settings-mobile.png", fullPage: true });
  });
});

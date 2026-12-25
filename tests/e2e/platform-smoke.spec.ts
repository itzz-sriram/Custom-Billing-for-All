import { test, expect } from "@playwright/test";

test.describe("Super Admin Tenant Settings — Smoke & Auth", () => {
  test("unauthenticated visitors to /platform are redirected to /login", async ({ page }) => {
    await page.goto("/platform");
    await expect(page).toHaveURL(/\/login/);
  });

  test("unauthenticated visitors to /platform/tenants are redirected to /login", async ({ page }) => {
    await page.goto("/platform/tenants");
    await expect(page).toHaveURL(/\/login/);
  });

  test("public landing page and login screen render cleanly", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Universal Billing").first()).toBeVisible();
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  });

  test("invalid invitation token shows friendly error without crashing", async ({ page }) => {
    await page.goto("/invite/invalid-token-does-not-exist");
    await expect(page.getByText(/not valid/i)).toBeVisible();
  });

  test("unauthenticated API call to platform tenant settings returns 401", async ({ request }) => {
    const res = await request.get("/api/v1/platform/tenants");
    expect(res.status()).toBe(401);
  });
});

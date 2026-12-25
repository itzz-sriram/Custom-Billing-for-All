# Release Checklist — Super Admin Tenant Settings

## Code & Static Checks
- [x] Branch `feat/super-admin-tenant-settings` clean of secrets and temporary dumps
- [x] `npx next typegen` passed
- [x] `npm run typecheck` passed (`0 errors`)
- [x] `npm run lint` passed (`0 errors, 0 warnings`)
- [x] `npm run build` passed

## Database & Verification
- [x] Additive SQL migration created: `drizzle/0001_super_admin_tenant_settings.sql`
- [x] Isolated test DB `universal_billing_test` verified
- [x] `scripts/verify.ts` passed (`32/32`)
- [x] `scripts/verify-platform-settings.ts` passed (`9/9`)
- [x] Playwright Chromium E2E suite executed (`platform-smoke.spec.ts` + `platform-authenticated.spec.ts`)
- [ ] Run against dedicated staging environment before merging to `main`
- [ ] Manual production backup confirmed prior to migration

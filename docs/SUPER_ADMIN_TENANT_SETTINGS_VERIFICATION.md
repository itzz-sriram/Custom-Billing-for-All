# Super Admin Tenant Settings — Phase 3 Verification Report

**Branch:** `feat/super-admin-tenant-settings`  
**Migration:** `drizzle/0001_super_admin_tenant_settings.sql`  
**Status:** Ready for human review & staging QA (not merged to `main`)

---

## 1. Security & Integrity Defects Found and Fixed in Phase 3

| # | Defect | Severity | Fix Applied |
|---|---|---|---|
| 1 | Historical issued invoices dynamically fell back to live `tenants.default_invoice_notes` on reprint, allowing retroactive changes to printed notes. | **High** | Removed dynamic fallback from `src/app/app/[tenantSlug]/invoices/[id]/page.tsx`. Default notes now strictly pre-fill new drafts in `invoices/new/page.tsx` only. |
| 2 | `applyAppearanceUpdate` wrote raw `logoDataUrl` base64 strings (up to 300 KB) into `audit_events.metadata`. | **Medium** | Added `redactForAudit()` in `src/lib/services/appearance.ts` so audit rows store `"[image data redacted]"` or `null`. |
| 3 | Logo upload validation only checked the `data:image/...;base64,` prefix without inspecting decoded bytes. | **Medium** | Added server-side `validateLogoDataUrl()` in `src/lib/services/appearance.ts` validating decoded byte size (<= 200 KB) and PNG/JPEG/WEBP magic bytes. |
| 4 | Staff invitation acceptance did not block suspended tenants or enforce active staff plan limits under a row lock. | **High** | Updated `src/app/api/v1/invitations/accept/route.ts` to lock the tenant row (`for("update")`), reject `suspended` tenants (`TENANT_SUSPENDED`), and enforce `plan.limits.staff`. |
| 5 | Pre-existing unused `eslint-disable` warning at `src/db/schema.ts:1`. | **Low** | Removed the unused directive so ESLint passes with 0 errors and 0 warnings. |

---

## 2. Settings Coverage Matrix

| Section | Setting / Control | Validation Schema | Endpoint (Platform) | DB Field | Runtime Consumer | Audit Event |
|---|---|---|---|---|---|---|
| Business & billing | `name`, `legalName`, `addressLine`, `city`, `pincode`, `phone`, `email` | `businessSettingsSchema` | `PATCH .../settings/business` | `tenants.*` | AppShell, new invoices, print header | `platform.tenant.business.updated` |
| Business & billing | `stateCode`, `gstin`, `pricesIncludeTax`, `invoiceRounding`, `discountApprovalPercent`, `invoiceSeries` | `businessSettingsSchema` | `PATCH .../settings/business` | `tenants.*` | Pricing engine, GST calculation, sequences | `platform.tenant.business.updated` |
| Business & billing | `defaultInvoiceNotes` | `businessSettingsSchema` | `PATCH .../settings/business` | `tenants.default_invoice_notes` | Pre-fills `NewInvoiceForm` only (historical invoices immutable) | `platform.tenant.business.updated` |
| Appearance | `brandName`, `primaryColor`, `density` | `appearanceSettingsSchema` | `PATCH .../settings/appearance` | `tenant_appearance.*` | `src/app/app/[tenantSlug]/layout.tsx` | `platform.tenant.appearance.updated` |
| Appearance | `logoDataUrl` | `appearanceSettingsSchema` + magic-byte check | `PATCH .../settings/appearance` | `tenant_appearance.logo_data_url` | `AppShell`, invoice print (`showLogoOnInvoice`) | `platform.tenant.appearance.updated` (redacted) |
| Appearance | `sidebarCollapsed` | `appearanceSettingsSchema` | `PATCH .../settings/appearance` | `tenant_appearance.sidebar_collapsed` | `AppShell` initial state | `platform.tenant.appearance.updated` |
| Appearance | `defaultLandingPage` | `appearanceSettingsSchema` | `PATCH .../settings/appearance` | `tenant_appearance.default_landing_page` | `/app/[tenantSlug]/page.tsx` redirect | `platform.tenant.appearance.updated` |
| Appearance | `invoiceTemplate`, `receiptHeader`, `receiptFooter`, `showLogoOnInvoice` | `appearanceSettingsSchema` | `PATCH .../settings/appearance` | `tenant_appearance.*` | `/app/[tenantSlug]/invoices/[id]/page.tsx` | `platform.tenant.appearance.updated` |
| Appearance | `theme`, `productView`, `receiptTemplate`, `showLogoOnReceipt`, `secondaryColor` | `appearanceSettingsSchema` | `PATCH .../settings/appearance` | `tenant_appearance.*` | Persisted & previewed (per-user `localStorage` overrides theme/view) | `platform.tenant.appearance.updated` |
| Branches & counters | Create / archive branch & register | `branchCreateSchema`, `branchUpdateSchema`, `registerCreateSchema`, `registerUpdateSchema` | `.../branches`, `.../registers` | `branches`, `registers` | Active branch switcher, POS shifts | `platform.tenant.branch.*`, `register.*` |
| Modules & plan | Enable/disable modules | `moduleToggleSchema` | `PATCH .../settings/modules` | `tenant_modules` | `navFor()`, backend `requireModule()` | `platform.tenant.module.updated` |
| Modules & plan | Plan assignment (`starter`/`growth`) | `planUpdateSchema` | `PATCH .../settings/plan` | `tenants.plan_code` | Branch/staff/register limits | `platform.tenant.plan.updated` |
| Staff & access | Add existing user, change role, deactivate, edit role permissions | `staffAddSchema`, `staffUpdateSchema`, `rolePermissionsUpdateSchema` | `.../staff`, `.../roles/[roleId]` | `memberships`, `role_permissions` | `resolveActor()`, `requirePermission()` | `platform.tenant.staff.*`, `role.*` |
| Staff & access | Single-use hashed invitations | Inline Zod schema | `GET/POST/DELETE .../staff/invitations`, `POST /api/v1/invitations/accept` | `staff_invitations` | `/invite/[token]` acceptance flow | `platform.tenant.staff.invited` (no raw token) |
| Tax & system | Tax classes & default tax class | `taxClassCreateSchema`, `taxClassUpdateSchema` | `.../tax-classes` | `tax_classes` | Catalogue & invoicing | `platform.tenant.tax.*` |
| Tax & system | `timezone`, `locale`, `currency`, `fiscalYearStartMonth` | `systemSettingsSchema` | `PATCH .../settings/system` | `tenants.*` | Dates, formatting, periods (locked after invoices exist) | `platform.tenant.system.updated` |

---

## 3. Database Migration & Deployment

- **Migration file:** `drizzle/0001_super_admin_tenant_settings.sql`
- **Additive changes:** `tenants.default_invoice_notes`, `tenants.settings_version`, `tenant_appearance`, `staff_invitations`
- **Safety:** All statements use `IF NOT EXISTS` and safe defaults. No existing tables, invoices, stock movements, or journals are modified or dropped.
- **Rollback:** Disable platform UI navigation or revert the app commit; additive columns/tables remain harmlessly ignored by older code. Back up PostgreSQL before running migrations in production.

---

## 4. Verification Status & Honest Blockers

### Executed Checks
- `npx tsx scripts/setup-test-db.ts` — **passed** (created isolated `universal_billing_test`, pushed schema, applied idempotent `drizzle/0001_super_admin_tenant_settings.sql`, ran `db-integrity.ts`)
- `npx tsx scripts/run-verify-isolated.ts` (`scripts/verify.ts` on `universal_billing_test`) — **passed (`32 passed, 0 failed, 32 total`)**
- `npx tsx scripts/verify-platform-settings.ts` (on `universal_billing_test`) — **passed (`9 passed, 0 failed, 9 total`)**
  - Optimistic concurrency (`expectedVersion` 409)
  - Logo validation (SVG, invalid base64, mismatched magic bytes rejected; valid PNG saved & redacted from `audit_events`)
  - Branch & register plan limits + cross-tenant branch/register rejection
  - Module core protection & dependency enforcement
  - Plan downgrade conflict blocking
  - Staff add, cross-tenant role/membership rejection, last-owner protection, owner role lock
  - Hashed-only staff invitation token storage
- `npx next typegen` — **passed**
- `npm run typecheck` — **passed (`0 errors`)**
- `npm run lint` — **passed (`0 errors, 0 warnings`)**
- `npm run build` — **passed** (all static and dynamic routes compiled)
- `npx tsx scripts/db-integrity.ts` — **passed (`EXIT=0`)**

- `npm run test:e2e` (Playwright Chromium against `universal_billing_test`) — **passed (`6 passed, 0 failed`)**
  - Authenticated Super Admin login → `/platform` → `/platform/tenants` → Manage Settings → edit & save Business & billing (`defaultInvoiceNotes`) → reload persistence verified → walked all 6 tabs + audit history + mobile `390×844` viewport
  - Unauthenticated `/platform` & `/platform/tenants` redirect to `/login`
  - Public landing page & login screen render (fixed `.card` background override bug on `/login` caught visually!)
  - Invalid invitation token friendly error
  - Unauthenticated `GET /api/v1/platform/tenants` returns `401`
- **Total automated tests passed:** **`47 passed, 0 failed`** (`32` business + `9` Super Admin security/concurrency + `6` Playwright Chromium E2E)

### Captured Visual Evidence
- `docs/screenshots/super-admin/platform-dashboard.png`
- `docs/screenshots/super-admin/tenant-directory.png`
- `docs/screenshots/tenant-settings/01-business-billing.png`
- `docs/screenshots/tenant-settings/02-appearance.png`
- `docs/screenshots/tenant-settings/03-branches-counters.png`
- `docs/screenshots/tenant-settings/04-modules-plan.png`
- `docs/screenshots/tenant-settings/05-staff-access.png`
- `docs/screenshots/tenant-settings/06-tax-system-audit.png`
- `docs/screenshots/mobile/tenant-settings-mobile.png`

### Remaining Limitations
- **CI remote execution:** `.github/workflows/verify.yml` is configured with PostgreSQL 16 + Playwright, pending remote GitHub Actions run after push.
- **Email delivery:** Not configured in this release; invitations use a clearly labeled single-use hashed invite-link workflow.

---

## 5. Merge Readiness Assessment

- **Code quality & static checks:** **Green** (`typecheck`, `lint` with 0 warnings, `build`, and `db-integrity` all pass).
- **Security & invariants:** **Hardened** (Phase 3 fixed historical invoice notes fallback, logo magic-byte validation, logo audit redaction, and invitation acceptance tenant suspension + staff limit checks).
- **Recommended next step before merging to `main`:** Run `scripts/verify.ts` and manual/Playwright smoke tests against a dedicated staging/test PostgreSQL database, and apply `drizzle/0001_super_admin_tenant_settings.sql` as part of deployment.

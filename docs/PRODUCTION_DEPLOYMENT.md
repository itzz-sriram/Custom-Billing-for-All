# Production Deployment & Rollback Guide

## Prerequisites
- PostgreSQL 16+ database with a verified backup taken before applying migrations.
- Node.js 22+ and `npm ci` dependencies installed.
- Environment variables configured:
  - `DATABASE_URL` (production PostgreSQL)
  - `UB_SECURE_COOKIES=1` (when behind HTTPS)
  - `UB_DEMO_MODE=0` (disable demo hints on login screen)

## 1. Apply Database Migration
Do **not** use `drizzle-kit push --force` in production. Apply the version-controlled SQL migration:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f drizzle/0001_super_admin_tenant_settings.sql
```

This migration is additive and idempotent (`IF NOT EXISTS`):
- Adds `tenants.default_invoice_notes` (`text`)
- Adds `tenants.settings_version` (`integer`, default `1`)
- Creates `tenant_appearance` table + constraints + unique index
- Creates `staff_invitations` table + constraints + indexes

## 2. Verify Integrity & Build
```bash
npx tsx scripts/db-integrity.ts
npm run typecheck
npm run lint
npm run build
npm run start
```

## 3. Rollback Procedure
Because all schema changes in `0001_super_admin_tenant_settings.sql` are additive and nullable/defaulted:
1. Revert the application deployment to the previous `main` release tag.
2. Older application code ignores the new columns/tables cleanly with zero downtime.
3. No destructive table drops are required for rollback.

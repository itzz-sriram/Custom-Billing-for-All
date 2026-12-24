# Universal Billing

**One billing engine, many counter configurations, independent tenants.** GST billing, counter POS, stock ledger, purchases and double-entry books for Indian businesses — delivered as a working fullstack application.

> **Environment note (ADR-0001):** the brief specified Vite + ASP.NET Core .NET 10. This sandbox is locked to Next.js 16 (App Router, React 19) + PostgreSQL + Drizzle ORM, and has no .NET SDK. The product is therefore implemented as a modular monolith in TypeScript with the same boundaries, invariants and service-layer design. See `docs/adr/0001-stack-and-scope.md`.

## What works (tested)

- **Identity & tenants** — email/password accounts (scrypt), server-side sessions, multi-tenant memberships, business switcher, onboarding that atomically creates tenant + roles + modules + branch + register + chart of accounts + fiscal periods + number series.
- **Roles & permissions** — eight tested role templates, 33 permission codes, enforced in the service layer on every action (not just hidden in the UI), with explicit denials where relevant (cashiers cannot see cost, approve credit, change credit terms or refund).
- **Catalogue & parties** — products/services, one SKU per item, units with whole/fractional rules, GST tax classes, barcodes, opening stock with journals, customers with credit terms, suppliers.
- **Counter POS** — barcode/SKU search, category tiles, held baskets, shift open/close with blind cash count, server-priced quotes, split tenders (cash/UPI/card/bank, manually recorded), cash change, approved credit within limits, idempotent finalisation, thermal/A4 receipt printing via browser.
- **Invoices & credit notes** — draft → finalise (re-priced, refuses silent changes with `PRICE_CHANGED`), immutable issued documents, manual receipts, partial returns with original-cost restock, credit notes, cash/bank refunds with drawer-shift requirement, B2B (IGST) / B2C (CGST+SGST) / bill-of-supply handling.
- **Stock** — immutable movement ledger, weighted-average cost, negative stock denied under row locks, goods receipts, supplier bills matched one-to-one, input GST, stock adjustments with reasons.
- **Books** — real double-entry: sale, receipt, refund, goods receipt, bill, supplier payment, adjustment journals; trial balance, P&L view, period close/reopen, journal drill-down, DB-level imbalance rejection and append-only guards.
- **Reports** — sales by day/item/cashier, collections by tender, GST working summary net of credit notes, stock position, receivable ageing, margin estimate with missing-cost warning.
- **Platform console** — aggregate tenant metrics and suspend/reactivate with a written reason; no tenant document browsing and no impersonation.
- **PWA shell** — installable manifest, shell-only service worker, offline fallback page. **Offline billing is not enabled** and is labelled as such everywhere.

## Quick start

Requirements: Node 22+, PostgreSQL 14+ reachable at `DATABASE_URL` (default in `.env`: `postgresql://postgres:postgres@127.0.0.1:5432/app_db`).

```bash
npm install
npx drizzle-kit push --force        # create the 40 tables
npx tsx scripts/seed.ts             # integrity triggers + two fictional demo businesses
npm run dev                         # http://localhost:3000  (production: npm run build && npm run start)
```

If you already have data and want a clean demo, reset the public schema first:

```bash
psql "$DATABASE_URL" -q <<'SQL'
SET client_min_messages = warning;
DO $$ DECLARE r record; BEGIN
  FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
    EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE';
  END LOOP;
END $$;
SQL
npx tsx scripts/seed.ts
```

`scripts/seed.ts` refuses to run if the demo tenants already exist. `npx tsx scripts/verify.ts` runs the 32-check verification suite against throwaway tenants (pricing vectors, idempotency, concurrency, returns limits, permissions, isolation, DB guards, reconciliation). Run `verify` before re-seeding, not after, if you want the demo database untouched.

### Demo access (fictional data only)

All demo logins use password **`Demo@2025`**. Set `UB_DEMO_MODE=0` to hide the hints on the sign-in page.

| Workspace | Login | Role |
|---|---|---|
| `/app/demo-retail` | owner@aranretail.demo | Owner (full) |
| `/app/demo-retail` | cashier@aranretail.demo | Cashier |
| `/app/demo-retail` | accountant@aranretail.demo | Accountant |
| `/app/demo-foods` | owner@kovaitiffin.demo | Owner |
| `/app/demo-foods` | cashier@kovaitiffin.demo | Cashier |
| `/platform` | admin@universalbilling.demo | Platform admin |

DEMO-RETAIL (Aran Retail & Provisions, Chennai) is seeded with 8 catalogue items, opening stock, 5 counter sales (change, split tender, approved credit, inter-state IGST, a reasoned 10% discount), two returns (one credited to a customer, one walk-in cash refund), a draft invoice awaiting finalisation, a goods receipt → supplier bill → part payment, and a wastage write-off. DEMO-FOOD (Kovai Tiffin Kitchen, Coimbatore) uses inclusive menu prices without stock tracking. Every seeded document is generated through the same services the API uses.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` / `npm run build` / `npm run start` | Next.js dev / production build / start |
| `npm run typecheck` | TypeScript without emit |
| `npm run lint` | ESLint (where available) |
| `npx drizzle-kit push --force` | Apply the schema to the configured database |
| `npx tsx scripts/db-integrity.ts` | Install the append-only / balance triggers only |
| `npx tsx scripts/seed.ts` | Integrity triggers + fictional demo data |
| `npx tsx scripts/verify.ts` | Automated verification suite (unit + integration) |
| `curl localhost:3000/api/health` | Liveness + database check |

## Documentation

- [Architecture](docs/architecture.md) · [Modules & pages](docs/module-matrix.md) · [Data dictionary](docs/data-dictionary.md)
- [API contracts](docs/api-contracts.md) · [Security model](docs/security-model.md) · [Tax compliance](docs/tax-compliance.md)
- [Offline protocol & honest status](docs/offline-protocol.md) · [Phased checklist](docs/phased-checklist.md) · [Testing & scenario matrix](docs/testing.md)
- [Operations, backup & limits](docs/operations.md) · [Decisions & assumptions](docs/adr/0001-stack-and-scope.md)

## Honest limitations (short list — full list in Help & docs)

No offline billing/sync queue; no e-invoice/IRN or e-way bill submission; India tax pack only; one GST registration per tenant; weighted-average costing only; no stock transfers, counts, batches/expiry or serials; no live payment gateway; no email invitations, custom roles or per-branch permissions; no expense entry, bank reconciliation or cash-flow statement; no webhooks/API keys/imports; no server-side PDF, label or direct printer/drawer control; tenant isolation is enforced in the service layer and tested, but PostgreSQL RLS is **not yet enabled**. Demo/trial pricing data is not a tax or legal opinion.

## Environment

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string (also read by drizzle.config.json) |
| `UB_DEMO_MODE` | no | `0` hides demo account hints on sign-in |
| `UB_SECURE_COOKIES` | no | Force `Secure` on the session cookie when not behind TLS-terminating proxy (auto-detected from `x-forwarded-proto`) |

No secrets are stored in code. The seed uses only fictional GSTINs generated from an offline checksum helper.

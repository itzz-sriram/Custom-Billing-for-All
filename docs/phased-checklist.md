# Phased checklist and backlog

Status meaning: **Done** = implemented, wired to persistence/API/UI and exercised by the verification suite or the seed walkthrough; **Partial** = a working subset with explicit limits; **Deferred** = not built (never advertised as working).

## Phase 0 — Foundations (Done, with one gap)

| Item | Status | Evidence / note |
|---|---|---|
| App scaffold, CI-style scripts, docs | Done | Next.js 16 + TypeScript + Tailwind v4; `npm run build/typecheck`; this docs set |
| PostgreSQL schema + constraints | Done | 40 tables, `npx drizzle-kit push`; UUID PKs, CHECK/UNIQUE/FK, partial unique index for open shifts |
| Identity, sessions, password hashing | Done | scrypt, hashed session tokens, httpOnly cookie; MFA/reset deferred |
| Roles, permissions, module registry | Done | 8 role templates, 33 permissions, 6 modules with dependency rules |
| Tenant isolation | Partial | Service-layer tenant scoping, membership-validated selectors, tested cross-tenant attack; **RLS not enabled** |
| Feature registry / plans | Partial | Modules + plan limits enforced (branches, registers); subscription billing deferred |
| Logging / correlation | Done | ProblemDetails with correlation id; unexpected errors logged with safe codes |
| Triggers for immutability and journal balance | Done | Installed by seed and verified |

## Phase 1 — Billing core (Done, with limits)

Onboarding (atomic tenant creation with roles, modules, branch, register, chart, periods, series) · catalogue with items/variants (single default variant per item), units, barcodes, tax classes, opening stock · customers & suppliers with GSTIN validation · **server pricing engine** with discounts, inclusive/exclusive GST, CGST/SGST/IGST, rounding · counter POS with shifts, held baskets, split tenders, change, approved credit, idempotent finalise · draft invoices with re-price guard · immutable issued invoices + printable receipt (A4/80 mm, copy log) · manual customer receipts · audit trail.

Limits: one variant per item, one registration per tenant, no price lists/tier pricing, no quotations or sales orders, no customer editing UI, no void flow (no reversal journals yet), no B2B invoice from POS with due-date overrides beyond customer terms.

## Phase 2 — Stock and purchases (Partial)

| Item | Status |
|---|---|
| Immutable movement ledger, weighted-average cost, negative stock denied | Done |
| Opening stock and adjustments with reasons/journals | Done |
| Goods receipt → supplier bill (one-to-one) with input GST and GRNI clearing | Done |
| Supplier payments (partial, allocated) | Done |
| Returns/exchanges restock or write-off with credit notes | Done (sales return path) |
| Transfers, physical counts, reorder/PO suggestions | Deferred |
| Lots/batches/expiry, serial/IMEI, warranty | Deferred |
| Purchase orders, purchase returns, landed cost, supplier debit notes | Deferred |
| FIFO costing | Deferred (weighted average only) |

## Phase 3 — Accounting (Partial, core postings Done)

| Item | Status |
|---|---|
| Chart of accounts, system mappings, balanced journals in the same transaction | Done |
| Sale, receipt, refund, goods receipt, supplier bill, supplier payment, adjustment, opening stock journals | Done |
| Trial balance, P&L view (revenue, COGS, other expenses), journal drill-down, period lock/reopen | Done |
| AR ageing, collections and dues derived from documents | Done |
| Balance sheet, cash-flow statement, formal statements | Deferred |
| Expense entry + categories, unpaid expense accrual | Deferred (chart has accounts, no UI/API) |
| Bank/cash transfers, deposits, reconciliation, gateway settlement/fees | Deferred |
| Manual journals, reversals, year-end closing entries, retained earnings roll | Deferred |
| Gateway payment intents, callbacks, refund failure states | Deferred |

## Phase 4 — Offline and hardware (Minimal)

Installable manifest + shell-only service worker + offline fallback + honest online-only blocking are **Done**. Offline billing, device leasing, sync/conflict resolution, barcode scanner testing, thermal printer/drawer/bridge integration, label printing and scales are **Deferred**; see `offline-protocol.md` for the full gate.

## Phase 5 — Growth (Deferred)

Coupons, promotions, loyalty, memberships, recurring contracts/autopay, commissions, reminders, imports/exports jobs, consent records — all deferred. (No tables or routes exist.)

## Phase 6 — Industry extensions (Deferred)

Restaurant tables/KOT/kitchen, appointments, service/workshop jobs, rental, assembly/BOM, hotel, wholesale sales orders/delivery notes — deferred. Templates currently configure modules and labels only.

## Phase 7 — Integrations and compliance (Deferred, labelled)

Scoped API keys, webhooks with signing/retries/replay, external order intake, payment gateway (sandbox → live), tax-provider integration, IRN/e-way bills, GSTR exports, async export jobs, importer with staged validation — deferred. Outbox events are queued in the database but no delivery worker is enabled. E-invoicing is represented only as `ManualReview`/`NotApplicable` labels.

## Phase 8 — Platform operations (Partial)

Done: aggregate metrics, tenant list, suspend/reactivate with reason and audit, platform control history, plan metadata and limits, clear separation from tenant workspaces.
Deferred: tenant creation from the console, plan changes, subscription billing, support-access grants, job retry console, backup/restore orchestration, security/admin management, performance tooling, staging smoke automation.

## Immediate next milestones (recommended order)

1. **RLS and runtime/migrator role separation**, with migration files replacing `push`, empty + upgrade tests and raw-SQL/RLS tests. This closes the largest security gap.
2. **Approval and reversal foundation**: period-safe journal reversal + void flow, maker-checker approval requests, staff invitations and custom role grants, session/security page.
3. **Expenses + bank/cash module**: expense entry with accounts, cash/bank transfers and statement import/reconciliation, balance sheet/cash-flow reports with correct labels.
4. **Gateway integration in sandbox**: payment intents, signed callbacks, provider inquiry, settlement reconciliation and refund states — then a second gateway.
5. **Phase 4 offline** strictly per the documented lease/sync protocol with the two-device release gate, and tested printer/bridge support.
6. **Growth and industry modules** in the order customers ask for them, each reusing the same pricing, stock and posting engine; no parallel maths.
7. **Compliance track**: effective-dated tax rule packs, HSN summary, IRP/e-way integration in sandbox with tax-professional review and release gates, then production credentials.

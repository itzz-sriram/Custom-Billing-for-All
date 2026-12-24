# Module, page and permission matrix

## Modules (entitlements)

| Code | Name | Requires | Core | What it gates |
|---|---|---|---|---|
| `invoices` | Invoicing & receipts | — | yes | Draft/finalise invoices, credit notes, receipts; invoice pages and APIs |
| `pos` | Counter POS | `invoices` | no | Quote calculation, finalisation, shifts, held baskets, POS page |
| `inventory` | Stock ledger | `invoices` | no | Balances, movements, adjustments; Inventory page |
| `purchases` | Purchases & suppliers | `inventory` | no | Goods receipts, supplier bills, supplier payments; Purchases page |
| `finance` | Accounting & books | `invoices` | no | Books page and period close/reopen API; journals post regardless |
| `reports` | Reports | — | yes | Reports page |

Templates enable a starting set: **retail** all six; **food_service** pos, invoices, finance, reports; **services** pos, invoices, finance, reports; **wholesale** invoices, inventory, purchases, finance, reports. Disabling keeps history readable/exportable, blocks new writes with `MODULE_DISABLED`, and is refused if a dependent module is enabled or the module is core.

## Permissions implemented (33)

`sales.quote`, `sales.finalize`, `sales.read`, `sales.draft.create`, `sales.discount.override`, `sales.credit.approve`, `invoices.read`, `returns.create`, `refunds.approve`, `payments.record`, `payments.read`, `catalog.read`, `catalog.write`, `catalog.archive`, `catalog.cost.read`, `customers.read`, `customers.write`, `suppliers.read`, `suppliers.write`, `purchases.read`, `purchases.write`, `purchases.pay`, `inventory.read`, `inventory.adjust`, `finance.read`, `finance.journal.read`, `finance.period.close`, `reports.read`, `audit.read`, `tenant.export`, `settings.write`, `settings.modules.write`, `settings.staff.manage`.

Role templates: owner (all except platform), manager (operations + approvals, no period close), cashier (quote/finalise/payments/customers/returns without refund approval; no cost, no credit approval, no settings), inventory, purchasing, accountant (books, period close, refunds, exports, read-only sales), sales, auditor (read-only), kitchen (catalogue read only). See `src/lib/features.ts` for exact sets.

## Page routes

| Page ID | Route | Access condition | Status |
|---|---|---|---|
| P01 | `/` | public | implemented |
| P02 / P03 | `/login`, `/register` | public (redirect if signed in) | implemented |
| P05 | `/onboarding` | signed in | implemented |
| P06 | `/select-business` | signed in | implemented |
| P10 / A24 | `/help` (install + limits) | public | implemented |
| — | `/offline` | public (SW fallback) | implemented |
| S01 | `/app/:slug/dashboard` | membership | implemented |
| S02–S04 | `/app/:slug/pos` (basket, review, tenders, completion) | module `pos` + `sales.quote`/`sales.finalize` | implemented; shift panel + held baskets + close shift |
| S05 | `/app/:slug/invoices/:id` (A4 + 80 mm print, copy log) | `invoices.read` or `sales.read` | implemented |
| S06 | `/app/:slug/invoices` | as above | implemented (filters, pagination, CSV export) |
| S07 | `/app/:slug/invoices/new` | `sales.draft.create` + module `invoices` | implemented |
| S08 | `/app/:slug/invoices/:id` (snapshot, timeline, receipts, returns) | as S05 | implemented |
| S14 / S15 | inside S08 (credit note + refund; list in sidebar) | `returns.create`; refunds need `refunds.approve` | implemented |
| C01 / C02 | `/app/:slug/catalog`, `/catalog/new` | `catalog.read` / `catalog.write` | implemented |
| C08 / C09 / C10 | `/app/:slug/inventory` (balances, movements, adjust) | module `inventory` + `inventory.read` | implemented; transfers/counts batches/serials deferred |
| C16–C19 | `/app/:slug/purchases` (suppliers, GRNs, bills) | module `purchases` + `purchases.read` | implemented; purchase returns deferred |
| F01 / F02 | `/app/:slug/customers`, `/customers/:id` | `customers.read` | implemented |
| F04–F07 | `/app/:slug/payments` (+ supplier tab) | `payments.read`; writing needs `payments.record`/`purchases.pay` | implemented |
| F08+ | Expenses, bank reconciliation, cash flow | — | not implemented |
| F10–F12, F15, F16 | `/app/:slug/finance` (trial balance, P&L, journals, periods) | module `finance` + `finance.read` | implemented |
| F13, F14, F17–F19 | cash/bank, reconciliation, balance sheet, cash flow | — | not implemented |
| R01–R07, R09(partial) | `/app/:slug/reports` | `reports.read` | implemented (sales, collections, tax summary, stock, ageing, margin); R08 customer report deferred |
| A01, A04–A06, A09, A10(read-only), A14 | `/app/:slug/settings` | `settings.write` / `settings.modules.write` / `settings.staff.manage` | partially implemented: business, tax classes (read), branches/registers, modules, staff (read), plan |
| A02–A03, A07–A08(partial), A11–A13, A15–A23 | — | — | deferred (see phased checklist) |
| P09 / A23 | account security, privacy | — | deferred |
| P07 invitations | — | — | deferred |
| Platform | `/platform` | `users.is_platform_admin` | implemented (aggregate metrics, suspend/reactivate, control history) |

POS is not a separate page for receipts: S05/S08 at `/invoices/:id` provides A4 and thermal print, reprint logging and the copy marker. Offline operations, kitchen display, tables, appointments, rentals, assembly and manufacturing pages are deferred with their modules.

## Decision table: where each rule is enforced

| Rule | Enforced in |
|---|---|
| Price/tax/total correctness | `src/lib/pricing.ts` (pure), called only on the server |
| Cost visibility | Server queries omit cost columns when `catalog.cost.read` is absent; quote DTOs never contain cost; forms hidden in UI |
| Tenant ownership of a document | Every query carries `tenant_id = actor.tenantId`; IDs are UUID-validated first |
| Branch scope | Actor branch used for quotes, stock, shifts, lists; mismatch gives `BRANCH_FORBIDDEN` |
| Immutability | Service design + DB triggers |
| Stock non-negative | Row lock in `issueStock`; aggregate pre-check inside the finalise transaction |
| Credit exposure | Sum of outstanding invoices + new balance vs credit limit, computed in the transaction |
| Period close | `openPeriodFor` in posting and document services |

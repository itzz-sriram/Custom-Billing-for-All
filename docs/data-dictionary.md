# Data dictionary

Single PostgreSQL schema `public`, snake_case, table prefixes by bounded context. 40 tables, all created by `src/db/schema.ts`. **Every operational table carries `tenant_id`**; reads and writes in services always include it. Money is `numeric(20,4)`, quantity `numeric(18,6)`, rates `numeric(9,4)`, stored as decimal strings. Timestamps are `timestamptz` (UTC); business dates are `date` plus the tenant/branch IANA zone used to derive them.

## Identity & tenancy

| Table | Key columns / invariants |
|---|---|
| `users` | unique lower-case `email`; scrypt `password_hash`; `is_platform_admin`; `disabled_at`; never stores sessions or plaintext |
| `sessions` | unique `token_hash` (sha-256 of a random 256-bit cookie value); `expires_at`, `revoked_at`, user agent |
| `tenants` | unique `slug`; `status` check active/suspended; `country`, `currency`, `timezone`, `locale`; `gstin` nullable (null ⇒ unregistered), `state_code`; `prices_include_tax`; `invoice_rounding` none/nearest; `invoice_series`; `discount_approval_percent`; `plan_code`, `template`; unique `client_request_id` for onboarding idempotency |
| `roles` | unique `(tenant_id, code)`, seeded from tested templates |
| `role_permissions` | unique `(role_id, permission)` with `effect` allow/deny; effective perms = allow minus deny |
| `memberships` | unique `(tenant_id, user_id)`, role FK, status active/disabled |
| `tenant_modules` | unique `(tenant_id, module_code)`, enabled boolean |
| `branches` | unique `(tenant_id, code)`; `state_code`, `timezone`, `is_default`, status active/archived |
| `registers` | unique `(tenant_id, branch_id, code)`; `is_active` |
| `shifts` | partial unique index **one open shift per register**; opening float, counts, expected, difference; closed shifts immutable by trigger |
| `number_sequences` | unique `(tenant_id, doc_type, series, fiscal_year)`; `next_number` = last allocated (0-based seed) |
| `tax_classes` | unique `(tenant_id, name)`; `kind` gst/exempt/nil/non_gst; rate 0–100; HSN/SAC; default flag |
| `categories` | unique `(tenant_id, name)`; optional parent (no cycles enforced in service/UI; only flat use today) |

## Catalogue & parties

| Table | Key columns / invariants |
|---|---|
| `items` | product/service check; service cannot track stock; unit code; tax class FK; status active/archived; category |
| `variants` | unique `(tenant_id, sku)`, unique `(tenant_id, barcode)` (NULLs distinct); sale price, purchase cost ≥ 0; reorder level; status |
| `customers` | `gstin`, `state_code`, credit limit ≥ 0, credit days 0–365; status |
| `suppliers` | `gstin`, `state_code`, payable days, status |

## Sales

| Table | Key columns / invariants |
|---|---|
| `sales_quotes` | per-tenant quote cache: `quote_hash`, payload (priced lines, totals, policy), `expires_at` (15 min); never a source of truth for pricing |
| `held_carts` | branch/user scoped, payload jsonb ≤ 16 KB, status held/resumed/abandoned/expired, expires 8 h, max 25 active per user |
| `invoices` | unique `(tenant_id, number)`; `doc_type` tax_invoice/bill_of_supply; status draft/issued/voided; totals non-negative checks; **issued ⇒ number + issued_at + finalized_by**; seller/customer snapshots jsonb; place of supply, supply type, fiscal year, due date; pricing hash/version; discount kind/value/reason; COGS + cost_complete; source pos/manual; register, shift; creators/finaliser |
| `invoice_lines` | unique `(invoice_id, line_no)`; quantity > 0; gross, allocated discount, net, taxable, tax treatment, tax name/rate, CGST/SGST/IGST, tax, line total, unit cost + cost total, cost_known, track_stock; snapshots of name/SKU/HSN/unit |
| `invoice_tax_lines` | one row per tax name/rate/treatment: taxable basis, CGST, SGST, IGST, total |
| `credit_notes` | unique `(tenant_id, number)`; invoice FK; reason; subtotal, taxable, tax, grand total; COGS reversed; refund amount/method; refund payment FK. **Immutable by trigger** |
| `credit_note_lines` | original invoice line FK; quantity; gross, discount reversed, taxable, tax, tax share, total; disposition restock/quarantine/damaged/not_returned; restock flag; cost total |
| `payments` | type customer_receipt/supplier_payment/refund; direction in/out; method cash/upi/card/bank; amount > 0; status confirmed/pending/failed/cancelled; confirmation_source manual/gateway; customer/supplier, shift, reference, tendered/change (cash). **Immutable by trigger** |
| `payment_allocations` | unique `(payment_id, invoice_id)`; amount > 0; **immutable** |
| `goods_receipts` / `goods_receipt_lines` | unique `(tenant_id, number)`; supplier, branch, subtotal; lines quantity > 0, cost ≥ 0; immutable |
| `purchase_bills` / `purchase_bill_lines` | unique `(tenant_id, number)`, unique `(tenant_id, receipt_id)` (one bill per receipt), unique `(tenant_id, supplier_id, supplier_invoice_no)`; input tax per line; immutable |
| `bill_allocations` | unique `(payment_id, bill_id)`; immutable |

## Stock

| Table | Key columns / invariants |
|---|---|
| `stock_balances` | unique `(tenant_id, branch_id, variant_id)`; quantity, reserved ≥ 0, avg_cost; projection of movements |
| `stock_movements` | **immutable**; unique `(tenant_id, effect_key)`; signed quantity ≠ 0, unit cost, signed value; movement_type opening/adjustment_in/adjustment_out/purchase_receipt/sale/sale_return; source type/id/line; reference |

No lots, serials, reservations, transfers, counts or cost layers tables exist in this slice; see the phased checklist.

## Finance

| Table | Key columns / invariants |
|---|---|
| `accounts` | unique `(tenant_id, code)`; unique `(tenant_id, system_code)`; type asset/liability/equity/revenue/expense; normal side |
| `fiscal_periods` | unique `(tenant_id, starts_on)`; status open/closed; closed_at/by |
| `journals` | **immutable**; unique `(tenant_id, effect_key)`; branch, period, entry_date, source_type/source_id, memo, reversal_of |
| `journal_lines` | **immutable**; FK journal (restrict) and account; debit ≥ 0, credit ≥ 0, exactly one side > 0; dimensions: customer, supplier; description. Deferred constraint trigger rejects unbalanced journals at commit |

System accounts: `cash 1000`, `bank 1010`, `ar 1020`, `inventory 1100`, `input_tax 1210`, `ap 2000`, `grni 2010`, `output_tax 2030`, `equity 3000`, `opening_equity 3100`, `revenue 4000`, `sales_returns 4010`, `rounding 4900`, `cogs 5000`, `stock_adjustment 5100`, `expense_default 5900`.

## Operations & platform

| Table | Key columns / invariants |
|---|---|
| `idempotency_requests` | unique `(tenant_id, scope, key)`; request hash; stored response jsonb |
| `audit_events` | **append-only**; tenant nullable (platform events), branch, actor id/name/type, action, entity type/id, summary, redacted metadata jsonb |
| `outbox_events` | tenant nullable; event type, payload jsonb, attempts, processed_at; delete blocked; no delivery worker yet |

## Integrity guards installed by `scripts/db-integrity.ts`

`ub_block_mutation` (append-only on credit notes, credit note lines, payments, payment allocations, goods receipts and lines, purchase bills and lines, bill allocations, stock movements, journals, journal lines, audit events; delete blocked on outbox and shifts), `ub_guard_invoice` (only drafts may be updated/deleted), `ub_guard_invoice_children` (lines/tax lines of issued invoices immutable; draft lines may be refreshed before issue), `ub_guard_closed_shift`, `ub_check_journal_balance` (deferred constraint trigger per journal line). The seed installs them; `verify.ts` also calls `ensureIntegrity()`.

## Deliberate omissions / known gaps

- No PostgreSQL RLS. Tenant isolation relies on every service query and page read filtering by `tenant_id` from the authenticated membership, plus UUID validation before casts.
- Single registration per tenant (no `legal_registrations` table); no multiple addresses per customer/supplier.
- No explicit `document_links`, `files`, `import_jobs`, `export_jobs`, pricing/promotion, loyalty, appointments, restaurant, rental, manufacturing or sync tables.
- JSONB is used only for snapshots, quote payloads, held-cart payloads, audit metadata, outbox payloads and stored idempotent responses — never in place of searchable financial lines.

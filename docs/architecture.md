# Architecture

## Shape

Universal Billing is one deployable Next.js 16 application (App Router, React 19, Node 20+) backed by one PostgreSQL database. It is a **modular monolith**: HTTP route handlers and server-rendered pages are thin; domain rules live in transaction-scoped services; the database is the source of truth.

```
Browser / installed PWA
   │  same-origin fetch (session cookie)  │  Server Components (RSC)
   ▼                                      ▼
src/app/api/v1/**  (REST, ProblemDetails)  src/app/app/[tenantSlug]/**  (pages)
   │  apiActor(req): session → membership → role → modules → branch
   ▼
src/lib/services/*   (transaction boundary, guards, idempotency, journal posting)
   ├─ tenancy       onboarding, settings, branches/registers, modules, platform status
   ├─ catalog       items, variants, customers, suppliers, priceable-line loader
   ├─ sales         quotes, finalise, drafts, returns/credit notes, shifts, held carts
   ├─ purchases     goods receipt → bill, stock adjustments
   ├─ payments      customer receipts, supplier payments
   ├─ finance       period close/reopen
   ├─ stock         row-locked receive/issue helpers
   ├─ core          numbering, open-period guard, balanced journal posting, audit, outbox
   └─ idempotency   advisory-locked exactly-once command wrapper
   ▼
src/lib/pricing.ts   deterministic, pure pricing + GST engine (ub-pricing-1)
   ▼
PostgreSQL  ·  Drizzle schema  ·  CHECK/UNIQUE/FK constraints  ·  trigger guards
```

## Locked decisions

| Concern | Decision |
|---|---|
| Money | `numeric(20,4)` columns, decimal strings at every boundary, `decimal.js` for arithmetic. No floats in pricing, tax, stock or journals. API/display amounts use 2 dp (`money2`), storage uses 4 dp. Quantities `numeric(18,6)`, rates `numeric(9,4)`. |
| Tenant context | Tenant is a **selector** (URL slug for pages, `X-UB-Tenant` header for API) validated against an active membership on every request. It is never an authorization grant; there is no client-supplied `tenant_id` anywhere in a payload. |
| Branch | Resolved from an `httpOnly` `ub_branch` cookie (tenantId:branchId) and re-validated against active branches of the tenant; falls back to the default branch. All lists, stock, shifts and invoices are branch-scoped. |
| Authorisation | Service functions require an actor and call `requirePermission` / `requireModule`; route handlers and pages repeat the gate for UX. Default deny. |
| Transactions | Every command that writes money, stock or documents runs in one `db.transaction`: document + lines + stock + journals + audit + outbox + idempotency record commit or roll back together. No external calls happen inside a transaction. |
| Idempotency | `idempotency_requests(tenant_id, scope, key)` with a canonical request hash; `pg_advisory_xact_lock` serialises the same key; same key + same hash replays the stored response; different hash is `409 DUPLICATE_OPERATION_KEY`. Keys are never consumed by failed attempts. |
| Numbering | `number_sequences` stores the last allocated number; the row is `UPDATE … RETURNING` inside the posting transaction, so concurrent invoices serialise and rollbacks never leave gaps. Series: `INV` (tax invoice), `BOS` (bill of supply), `CN`, `GRN`, `PBILL`; per fiscal year. |
| Periods | Monthly periods, Indian fiscal year (Apr–Mar). Any posting path calls `openPeriodFor`; closed or missing periods are refused. New fiscal years auto-provision their twelve open months the first time they are reached. |
| Pricing | `computePricing` is pure and versioned. Order: gross → invoice-level pro-rata discount (largest-remainder paise allocation) → inclusive/exclusive tax → CGST/SGST or IGST → explicit rounding → totals. Quotes carry a hash binding pricing, tenant, branch, customer, lines and discount. |
| Immutability | Issued invoices, credit notes, payments, allocations, goods receipts, supplier bills, stock movements, journals and audit events reject UPDATE/DELETE through triggers. Journals are additionally required to balance at commit by a deferred constraint trigger. |
| Accounting | A single posting service resolves system-coded accounts, validates one-sided lines, resolves the open period and posts idempotently per `(tenant, effectKey)`. Every event is posted synchronously; there is no "pending accounting" state in this slice. |
| Stock | `stock_balances` is a projection; `stock_movements` is the immutable ledger with a unique effect key per source effect. Weighted-average cost updates only on receipts; issues use the locked average cost. |
| Pages | `src/app/**/page.tsx` are Server Components that query with Drizzle using the tenant from the session membership. Client components only receive DTOs and call the REST API.

## Request lifecycle (POS finalise)

1. `POST /api/v1/pos/sales/finalize` → same-origin check → `Idempotency-Key` parsed → `apiActor` resolves session, membership, role, modules, branch.
2. Service authorises `sales.finalize` and module `pos`, canonicalises payload, takes the replay fast path or opens a transaction with an advisory lock.
3. Quote is loaded and must be unexpired and owned by the actor. Pricing context (variant + tax class + branch stock average cost) is loaded fresh inside the transaction; pricing runs; discount policy is checked; the recomputed quote hash must equal both the stored quote and the submitted hash (else `409 PRICE_CHANGED` with previous/current totals).
4. Register and open shift are validated and locked. Tenders are applied server-side (cash may over-tender to change; non-cash may not). Any balance must have a customer, `sales.credit.approve`, explicit `creditApproved`, and headroom under the credit limit.
5. Open period is verified and the document number is allocated. Tracked variants are locked in sorted order and stock is issued at the locked average cost; services/untracked items never move stock.
6. Invoice + lines + tax lines are written (issued, immutable). One payment row and allocation per applied tender, each with a receipt journal. The sale journal debits AR, credits revenue/output tax/rounding and posts COGS/inventory.
7. Audit event + outbox event (`invoice.issued`, `payment.confirmed`) + the stored response are written in the same transaction. Response follows the documented contract (`201` first time, `200` with `x-idempotent-replay` on replay).

## Error surface

Domain code throws `ApiError(code, message?, details?, status?)`. `src/lib/server/api.ts` converts it to ProblemDetails: `{type,title,status,code,detail,correlationId,details}`. Unexpected errors are logged with a correlation id, a safe code and a truncated message (no secrets or PII) and returned as `500 INTERNAL_ERROR`.

## Known architectural gaps

- PostgreSQL RLS and a dedicated runtime role are not enabled; see `docs/security-model.md`.
- Pages perform their own reads with Drizzle (tenant predicate in every query) rather than a repository layer; this is consistent but should be moved behind shared queries before the surface grows.
- Outbox rows are written but no delivery worker exists yet.
- Schema is applied with `drizzle-kit push` in this pilot; forward-only migration files and a separate migrator role are deferred.

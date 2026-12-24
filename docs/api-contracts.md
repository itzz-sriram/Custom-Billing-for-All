# REST API contracts (`/api/v1`)

## Conventions

- JSON in/out; decimal **strings** for every amount/quantity (`"1265.00"`, `"0.75"`); UUIDs; dates `YYYY-MM-DD`; instants ISO-8601 UTC.
- Auth: `ub_session` cookie (httpOnly, SameSite=Lax, Secure when the request came over HTTPS). State-changing requests with an `Origin` header must be same-origin.
- Tenant selector: `X-UB-Tenant: <slug>` on tenant-scoped endpoints; validated against an active membership. There is no `tenant_id` field in any body.
- Idempotency: `Idempotency-Key` (8–128 chars) required on finalisation, payments, returns, receipts, bills, adjustments. Same key + same canonical payload returns the stored response (HTTP 200 + `x-idempotent-replay: true`); same key + different payload → `409 DUPLICATE_OPERATION_KEY`.
- Errors: ProblemDetails JSON `{type,title,status,code,detail,correlationId,details}`; `x-correlation-id` echoed.
- Pagination/bounds: invoice list is page-based (15) with allow-listed status; exports bounded to 5,000 rows; API collections are bounded in their services.
- Every response is authorised per resource; a document/ID outside the tenant yields `404 NOT_FOUND` (no cross-tenant enumeration).

## Implemented endpoints

| Method | Path | Permission / notes |
|---|---|---|
| GET | `/api/health` | liveness + DB check |
| POST | `/api/v1/auth/register` | name, email, password, `acceptTerms: true`; optional `Idempotency-Key` not needed (unique email) |
| POST | `/api/v1/auth/login` | email/password; best-effort process-local throttle (8 failures / 10 min / email+IP) |
| POST | `/api/v1/auth/logout` | revokes current session, clears cookie |
| GET | `/api/v1/auth/me` | user + memberships |
| POST | `/api/v1/tenants` | signed-in user; creates tenant atomically; `Idempotency-Key` → onboarding replay protection |
| POST | `/api/v1/session/branch` | sets active branch cookie (validated branch of the selected tenant) |
| POST | `/api/v1/catalog/items` | `catalog.write` (cost inputs need `catalog.cost.read`; opening stock needs `inventory.adjust` + module `inventory`) |
| PATCH | `/api/v1/catalog/variants/:id` | `catalog.write`; cost needs `catalog.cost.read`; audit |
| POST | `/api/v1/catalog/items/:id/archive` | `catalog.archive` |
| POST | `/api/v1/customers`, PATCH `/api/v1/customers/:id` | `customers.write`; credit limit/days need `sales.credit.approve` |
| POST | `/api/v1/suppliers` | `suppliers.write` |
| POST | `/api/v1/sales/quotes` | `sales.quote` + module `pos` (server pricing DTO; contains **no cost**) |
| POST | `/api/v1/pos/sales/finalize` | `sales.finalize` + module `pos`; `Idempotency-Key` required |
| GET/POST | `/api/v1/pos/carts` | list / hold basket (`sales.quote`, module `pos`) |
| POST | `/api/v1/pos/carts/:id/resume` \| `/discard` | consumes/discards held basket |
| POST | `/api/v1/shifts` | open shift (`sales.finalize`, module `pos`) |
| POST | `/api/v1/shifts/close` | blind count; server computes expected cash from posted cash movements |
| POST | `/api/v1/invoices` | draft invoice (`sales.draft.create`, module `invoices`) |
| POST | `/api/v1/invoices/:id/finalize` | `sales.finalize`; `Idempotency-Key`; recomputes and refuses changes with `PRICE_CHANGED` |
| POST | `/api/v1/invoices/:id/returns` | `returns.create`; refund methods need `refunds.approve`; `Idempotency-Key` |
| POST | `/api/v1/invoices/:id/print` | logs a print/reprint (copy number) without re-posting |
| DELETE | `/api/v1/invoices/:id` | drafts only (`sales.draft.create`) |
| POST | `/api/v1/payments` | body `type: customer_receipt` (`payments.record`) or `supplier_payment` (`purchases.pay`); `Idempotency-Key` |
| POST | `/api/v1/purchases/receipts` | `purchases.write`, module `purchases`; `Idempotency-Key` |
| POST | `/api/v1/purchases/bills` | `purchases.write`; one bill per receipt; unique supplier invoice per supplier; `Idempotency-Key` |
| POST | `/api/v1/inventory/adjustments` | `inventory.adjust`, module `inventory`; `Idempotency-Key` |
| POST | `/api/v1/finance/periods` | `finance.period.close`; action close/reopen; audited |
| PATCH | `/api/v1/settings/business` | `settings.write`; GSTIN re-validated; audit |
| PATCH | `/api/v1/settings/modules` | `settings.modules.write`; dependency rules; core modules refused |
| POST | `/api/v1/branches`, `/api/v1/registers` | `settings.write`; plan limits |
| POST | `/api/v1/platform/tenants/status` | platform admin only; suspend requires reason ≥ 5 chars; audited as `actor_type = platform` |
| GET | `/api/v1/exports/invoices?tenant=slug` | `tenant.export`; CSV, formula-injection safe, max 5,000 rows, export audited |

Not yet present (documented backlog): external API keys/scopes, webhooks, gateway intents/callbacks, tax-authority/e-invoice endpoints, recurring/coupon/loyalty/industry routes, offline sync routes, import/export jobs, staff invitations, account security/MFA.

## Pricing quote (`POST /api/v1/sales/quotes`)

Request:
```json
{
  "customerId": "0f3a…",
  "lines": [
    { "clientLineId": "l1", "variantId": "a41e…", "quantity": "2" },
    { "clientLineId": "l2", "variantId": "7c9d…", "quantity": "1" }
  ],
  "discount": { "kind": "amount", "value": "100.00", "reason": "Goodwill" }
}
```
Response (abridged):
```json
{
  "quoteId": "…", "quoteHash": "…", "currency": "INR", "expiresAt": "2026-12-22T12:15:00.000Z",
  "lines": [{ "clientLineId": "l1", "variantId": "…", "itemName": "Sona Masoori Rice", "quantity": "2", "unitPrice": "500.00",
              "taxableAmount": "920.00", "taxName": "GST 10% (test)", "taxRate": "10", "taxTreatment": "taxable", "taxAmount": "92.00", "lineTotal": "1012.00" }],
  "totals": { "subtotal": "1250.00", "discountTotal": "100.00", "taxableTotal": "1150.00", "exemptTotal": "0.00", "taxTotal": "115.00", "roundingAdjustment": "0.00", "grandTotal": "1265.00" },
  "taxBreakdown": [{ "taxName": "GST 10% (test)", "ratePercent": "10", "taxableBasis": "1150.00", "cgst": "57.50", "sgst": "57.50", "igst": "0.00", "total": "115.00" }],
  "discount": { "kind": "amount", "value": "100.00", "reason": "Goodwill" },
  "taxContext": { "documentType": "tax_invoice", "supplyType": "intra", "placeOfSupplyState": "33", "pricesIncludeTax": false, "reason": "Place of supply is in the seller's state: CGST + SGST." },
  "warnings": []
}
```
Discount policy: any discount requires a reason; a discount above the tenant threshold (default 10% of bill) requires `sales.discount.override`, otherwise `403 APPROVAL_REQUIRED`.

## Finalise (`POST /api/v1/pos/sales/finalize`, `Idempotency-Key` required)

Request:
```json
{
  "branchId": "…", "registerId": "…", "customerId": null,
  "lines": [{ "clientLineId": "l1", "variantId": "…", "quantity": "2" }],
  "discount": null,
  "tenders": [{ "method": "cash", "amount": "1500.00" }],
  "creditApproved": false,
  "quoteId": "…", "quoteHash": "…"
}
```
`201 Created`:
```json
{
  "operationId": "…", "state": "Issued", "invoiceId": "…", "invoiceNumber": "INV/2026-27/000001",
  "commercialStatus": "Issued", "regulatoryStatus": "NotApplicable", "paymentStatus": "Paid",
  "total": "1475.00", "paid": "1475.00", "balance": "0.00", "currency": "INR", "change": "25.00",
  "docType": "tax_invoice", "supplyType": "intra", "receiptUrl": "/app/demo-retail/invoices/…"
}
```
`409 PRICE_CHANGED`:
```json
{ "type": "…/price_changed", "title": "Prices or taxes changed since the quote", "status": 409, "code": "PRICE_CHANGED",
  "correlationId": "…", "details": { "previousTotal": "1475.00", "currentTotal": "1499.00", "currency": "INR" } }
```
`200 OK` replay: same body, header `x-idempotent-replay: true`.

Tender rules: cash may exceed the amount due (difference becomes change, never revenue); UPI/card/bank may not exceed it; tenders after the bill is settled are rejected. Any remaining balance needs a customer, `sales.credit.approve`, `creditApproved: true`, and headroom under the customer's credit limit (else `403 APPROVAL_REQUIRED` or `CREDIT_LIMIT_EXCEEDED`).

## Returns (`POST /api/v1/invoices/:id/returns`, `Idempotency-Key`)

```json
{ "lines": [{ "invoiceLineId": "…", "quantity": "1", "disposition": "restock" }], "reason": "Damaged pack", "refundMethod": "none" }
```
Dispositions: `restock`, `quarantine`, `damaged`, `not_returned` (only `restock` returns sellable stock and reverses COGS). Credits use the original line snapshots; partial returns prorate each component with multiply-before-divide, round half-up and clamp to the remaining amount; a full remaining return takes the remainder exactly. Response includes `creditNoteNumber`, `grandTotal`, `appliedToInvoice`, `refundAmount`, `customerCreditRemaining`, `invoiceBalanceAfter`, `cogsReversed`. Refund rules: credit note first offsets any open invoice balance; only the remainder can be refunded; walk-in returns must be refunded (no customer account); cash refunds need an open shift in the invoice's branch. Refund methods require `refunds.approve`.

## Error codes used

`VALIDATION_ERROR`, `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `FORBIDDEN`, `NOT_FOUND`, `EMAIL_TAKEN`, `ACCOUNT_DISABLED`, `RATE_LIMITED`, `TENANT_SUSPENDED`, `NOT_ALLOWED`, `GSTIN_INVALID`, `TENDER_INVALID`, `CUSTOMER_REQUIRED`, `APPROVAL_REQUIRED`, `CREDIT_LIMIT_EXCEEDED`, `PRICE_CHANGED`, `STOCK_UNAVAILABLE`, `RETURN_LIMIT_EXCEEDED`, `DUPLICATE_OPERATION_KEY`, `DUPLICATE_REVIEWED`, `PERIOD_LOCKED`, `NO_OPEN_PERIOD`, `SHIFT_REQUIRED`, `SHIFT_CLOSED`, `MODULE_DISABLED`, `MODULE_REQUIRED`, `MODULE_DEPENDENCY`, `BRANCH_FORBIDDEN`, `LIMIT_REACHED`, `BILL_ALREADY_RECORDED`, `DUPLICATE_SUPPLIER_INVOICE`, `DOCUMENT_ALREADY_ISSUED`, `QUOTE_EXPIRED`, `INTERNAL_ERROR`. Reserved by the contract but not emitted yet: `INVALID_SERIAL`, `OPERATION_PENDING`, `PAYMENT_UNCONFIRMED`, `OFFLINE_LEASE_EXPIRED`, `OFFLINE_CONFLICT`, `REGULATORY_PENDING`.

## Sample session (curl)

```bash
curl -s -c /tmp/ub.jar -H 'content-type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"cashier@aranretail.demo","password":"Demo@2025"}' http://localhost:3000/api/v1/auth/login

curl -s -b /tmp/ub.jar -H 'X-UB-Tenant: demo-retail' http://localhost:3000/api/v1/pos/carts
```
(To price and finalise from curl you must hold a quote returned by `/sales/quotes`; quotes are single-user and expire in 15 minutes.)

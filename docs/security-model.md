# Security and privacy model

## Controls implemented

| Area | Control |
|---|---|
| Authentication | Email + password; scrypt (N=16384, r=8, p=1) with per-user salt and constant-time compare; unknown emails do the same derivation. Registration requires an explicit risk acknowledgement. Server-side session records store only a SHA-256 of a 256-bit random cookie; 14-day expiry; logout revokes the row. |
| Cookies | `httpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `x-forwarded-proto=https`. No tokens, secrets or tenant data in localStorage. |
| CSRF | Same-origin check on every mutating API request that carries an `Origin`; SameSite cookie; JSON-only bodies. |
| Tenant isolation | Every query, page read and service call filters by `tenant_id` resolved from the session membership. Tenant selectors are validated; UUIDs are validated before reaching PostgreSQL casts. Cross-tenant document access returns `404`; cross-tenant item pricing is rejected. Verified by test ("Tenant isolation"). |
| Authorization | Server-side permission checks in service functions (default deny); module entitlements; resource ownership (draft must belong to the branch; held carts belong to their user; quotes bind to their creator). UI gating is cosmetic only. |
| Field-level protection | Cost fields are omitted from queries and DTOs unless `catalog.cost.read`; quotes never include cost; credits/margins gated by the same permission. |
| Money integrity | Prices, discounts, tax, tenders, change and credit exposure are computed only on the server. Client-supplied prices are ignored (only variant + quantity are accepted). |
| Idempotency / replay | Advisory-locked idempotency keys with canonical request hashes; different payload under an existing key is rejected. |
| Immutability | Issued invoices, credit notes, payments, allocations, goods receipts, bills, stock movements, journals and audit events are protected by triggers; issued invoice lines/tax lines and closed shifts likewise. |
| Accounting integrity | Service-level balance check plus a deferred constraint trigger that rejects any unbalanced journal at commit; one-sided line check constraint. |
| Input validation | Zod schemas at every route boundary; bounded lengths; enum allow-lists; decimal-string regexes; server-side normalisation of emails/SKUs/GSTINs. |
| Uploads / files | None accepted. No public buckets, no file-serving routes. |
| Public documents | None (no share tokens or public invoice links). The only unauthenticated pages are marketing/auth/help/offline. |
| Logging | Unexpected errors log origin (`api:<name>`), correlation id, safe code and a truncated message. Passwords, cookies, tokens, payment payloads and customer PII are never logged. Audit metadata holds IDs, totals and methods, not contact details. |
| Platform separation | Platform console requires `users.is_platform_admin`; it has no tenant-document browsing and no impersonation. Suspend/reactivate requires a written reason and is audited. Platform admins who are not members cannot open tenant routes. |
| Headers | Next.js defaults. No custom CSP or HSTS has been added yet. |

## Threat review (what is mitigated, and how)

| Threat | Mitigation | Residual |
|---|---|---|
| Cross-tenant ID swap | Tenant predicate on every query + UUID validation + membership-derived tenant. Tested via service-level attack. | Raw SQL written later must keep the predicate; RLS absent. |
| Branch leak | Lists/scoping filter by active branch; cross-branch IDs rejected in finalisation, returns (invoice branch used), receipts, bills. | Every member can switch to any branch of their tenant; per-branch membership is deferred. |
| Role escalation | Permissions resolved from the role and enforced in services; no API lets a member change roles, invite users or elevate themselves. | Invitations/role editing are not built; platform staff would provision them. |
| Price manipulation | Client sends item+quantity only; server prices and re-validates quote hash, requiring a fresh quote on any change. | None identified in the flow. |
| Refund fraud | Credit note first offsets open balance; refund is capped by receipts paid and previous refunds; walk-in must be refunded; cash refunds need a drawer shift; refunds require `refunds.approve`. | No gateway refund failure/chargeback states (manual only). |
| Coupon/points replay | Not applicable yet (growth module not built). | — |
| Duplicate submissions / retries | Idempotency keys on all money/stock commands, including replay of the stored response. | Callback idempotency awaits gateways. |
| SQL injection | Drizzle parameter binding; raw `sql` fragments use parameters, never string concatenation of user input. | `sql.raw` is used only for static trigger DDL and enum-checked patterns. |
| XSS | React escaping; no `dangerouslySetInnerHTML`; IDs rendered as text. | CSP not yet added. |
| CSRF | Origin check + SameSite=Lax. | — |
| Account takeover | Hash + salt, generic credential errors, session revocation on logout. | No MFA, no lockout in DB, no email verification/password reset flow, no session list/revoke UI. Throttle is process-local. |
| Malicious import | Imports are not implemented. | CSV export is formula-injection safe; no import endpoint to attack yet. |
| File exposure | No uploads or signed URLs. | — |
| Insider abuse | Append-only audit trail; cost hidden from cashiers; approvals for credit/discount/refund by permission; platform actions audited separately. | Audit UI is only a recent list/dashboard; no bulk anomaly alerting. |
| Offline theft | Offline operations are not enabled. A shell-only service worker caches nothing authenticated. | Device binding/leases are future work. |
| Data loss | Single PostgreSQL database; demo data is reproducible. | No backup/restore drill has been executed; see operations. |

## Role defaults relevant to sensitive actions

- `sales.credit.approve` (owner, manager, accountant): POS credit balance completion and customer credit-limit changes.
- `sales.discount.override` (owner, manager): discount above the tenant threshold. Any discount needs a reason.
- `refunds.approve` (owner, manager, accountant): return refund methods cash/bank.
- `catalog.cost.read`: cost columns, margin on dashboard/reports, opening stock at cost.
- `finance.period.close`: close/reopen periods.
- `tenant.export`: invoice CSV export (audited).
- `settings.write` / `settings.modules.write` / `settings.staff.manage`: business settings, module toggles, staff visibility.

## Known gaps to close before a real multi-tenant production launch

1. **Row-level security** is not enabled. Planned: non-owner runtime role, `ENABLE`+`FORCE ROW LEVEL SECURITY` with `current_setting('app.tenant_id')` set per transaction, migrator-role separation, and raw-SQL/worker tests.
2. MFA for privileged roles; durable login throttling/lockout; email verification; password reset; session management UI; forced revocation on role change.
3. CSP, HSTS, `Referrer-Policy`, `X-Content-Type-Options` and frame-ancestors at the reverse proxy/app layer.
4. Encrypted provider credentials, webhook signing secrets and key rotation (none exist yet).
5. Real gateway integration: hosted/tokenised capture only, raw-payload signature verification, merchant/amount/currency/reference matching, replay protection, provider inquiry before retry, callback idempotency, settlement reconciliation.
6. Support-access grants with tenant approval, time limits, reason, two-person approval where required, revocation and banner — plus an audited owner-recovery procedure.
7. Dependency/SBOM scanning, secret scanning, penetration test and a written incident runbook.

## Privacy

Data minimisation: customer contact details are optional; documents store name, GSTIN, state and billing address only when needed for tax/printing; walk-in sales store no personal data. Sessions store an optional user agent. Exports are role-gated and audited; the CSV includes customer name and GSTIN but no phone/email. Retention, erasure/export workflows and legal-hold handling are not implemented and must be defined with counsel before real use. Backups (when configured by the operator) must be encrypted and access-controlled.

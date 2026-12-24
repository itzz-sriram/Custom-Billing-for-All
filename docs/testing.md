# Testing and scenario matrix

## How to run

```bash
npx tsx scripts/verify.ts     # automated verification suite (unit + integration on the real database)
npx tsc --noEmit --pretty false
npx next typegen && npm run build
npm run lint                  # ESLint
```

`scripts/verify.ts` runs against the configured PostgreSQL database, on its own throwaway tenants (`verify-a-*`, `verify-b-*`), and installs the integrity triggers. Re-run `npx tsx scripts/seed.ts` after a reset to restore a clean demo. It exits non-zero on any failure.

### Last recorded verification result

```
RESULT: 32 passed, 0 failed, 32 total
```

Included in the 32: 9 pure unit tests and 23 integration tests covering the vectors, idempotency, concurrency, returns, purchase cycle, period locks, modules, role denials, tenant isolation, database guards and reconciliation. Earlier runs exposed two real defects that were fixed: an off-by-one in document numbering (first invoice was `…000002`) and a partial-return proration bug (`1500 × 1/3` floored to 499.99 instead of 500.00).

## Automated checks in `scripts/verify.ts`

| Group | Checks |
|---|---|
| Unit — pricing | Test vector 2×500 + 250 service − 100 = 1150 taxable, 10% = 115 tax, 1265 total; inclusive 110 @10% = 100 + 10; IGST for inter-state; unregistered/bill of supply without tax; exempt/nil/non-GST bases; zero/negative/fractional-on-whole-unit rejection; 0.75 kg fractional total; explicit rounding; GSTIN format/check digit/state validation; pricing hash stability. |
| Integration — sales | Cash sale with change (1475 total, 25 change, COGS 800); replay of the same payload/key returns the original (no extra invoice); same key with changed quantity → `DUPLICATE_OPERATION_KEY`; split cash+UPI settles in full; non-cash over-tender rejected; partial credit (2065 total, 1100 paid, 965 balance); credit without explicit approval rejected; credit limit enforced; cashier denied credit, over-threshold discount, cost entry and refund; two-register race for the last unit (one wins, one `STOCK_UNAVAILABLE`); fractional stock 4.75 kg after selling 0.75; whole-unit fraction rejected. |
| Integration — returns | Return 1 of 3 uses original snapshot (590.00 credit, 400.00 COGS reversed, balance 965 → 375); over-return rejected; walk-in return without refund rejected; walk-in cash refund of 590.00 attaches to the open shift; damaged goods are not restocked. |
| Integration — purchases | Goods receipt adds stock once and totals 1950.00; bill tax 351.00 and grand total 2301.00; duplicate bill for the same receipt rejected; supplier part-payment leaves 1301.00. |
| Integration — drafts & periods | Draft finalise after a price change is refused with `PRICE_CHANGED`; draft discard removes it; closed period blocks a new sale with `PERIOD_LOCKED`; reopening restores posting; period actions are audited. |
| Integration — modules & entitlements | Core module cannot be disabled; disabling `inventory` while `purchases` is on is refused; once disabled, quotes are refused with `MODULE_DISABLED`; re-enabling restores quoting. |
| Integration — tax scenarios | Tenant B inclusive pricing: 105 incl. 5% → taxable 100, tax 5; identical SKU across tenants allowed; unregistered tenant B emits a bill of supply with no tax; walk-in AR nets to zero. |
| Integration — isolation | A member of tenant A cannot create a return against tenant B's invoice (`NOT_FOUND`) or price tenant B's variant (`VALIDATION_ERROR`). |
| Database guards | Raw `UPDATE` of an issued invoice fails; raw `DELETE` of journal lines fails; an unbalanced journal inserted directly is rejected at commit and leaves no row. |
| Reconciliation | Trial balance difference 0 for both tenants; no unbalanced journals; stock balances equal movement sums; AR control equals customer dues for tenant A; no duplicate invoice numbers. |

## Scenario matrix (release-blocker list from the brief)

| ID | Scenario | Status |
|---|---|---|
| T01 | Duplicate signup → one tenant | Partial: unique email + onboarding `clientRequestId` replay implemented; not in automated suite |
| T02 | Product + service sale, stock only tracked, balanced journal | Automated |
| T03 | Cash with change (change ≠ revenue) | Automated |
| T04 | Split UPI + cash → paid | Automated |
| T05 | Partial/authorised credit; limit enforced; forbidden rejected | Automated (ageing report exists; not asserted) |
| T06–T08 | QR shown but unverified; gateway callbacks; captured-then-failure | Not applicable / deferred — no gateway |
| T09 | Lost response → same result on replay | Automated |
| T10 | Same key, different quantity → 409 | Automated |
| T11 | Two registers, last unit → one wins | Automated (two concurrent finalisations on the same register; multi-register equivalent) |
| T12 | Concurrent numbering unique | Partial: concurrency + uniqueness assertion; no gap report |
| T13 | Receipt + bill → one stock receipt | Automated |
| T14 | Fractional UOM without drift | Automated |
| T15 | Partial return allowed, excess rejected | Automated |
| T16 | Refund timeout → one refund | Deferred (manual refunds only) |
| T17 | Damaged return not restocked | Automated for disposition semantics; no quarantine bucket |
| T18–T21 | Serials, expired lots, transfers, advances/deposits | Deferred |
| T22 | Unbalanced/mutated journal rejected; reversal works | Guard + imbalance automated; reversal deferred |
| T23 | Reports reconcile; missing cost explicit | Partial: books reconciliation automated; report UI exists; missing-cost flag on invoices and dashboard/report notes |
| T24 | Closed period blocks backdating | Automated |
| T25 | Inclusive/exclusive tax vectors | Automated |
| T26 | Reprint keeps snapshot | Partial: immutability automated; print copy log implemented, not automated |
| T27 | GST provider failure stays pending, no fake IRN | Not applicable — no provider; labelled `ManualReview` |
| T28 | Bad webhook signature rejected, audited | Deferred (no webhooks) |
| T29 | Cross-tenant read/list/report blocked | Partial: service-level isolation automated; list/report pages rely on the same tenant filter, not individually asserted; no RLS |
| T30 | Cashier denied refund/cost/price admin | Automated for credit, discount, cost entry, credit limit and refund |
| T31 | Disabled module blocks new, keeps history | Automated for modules; history remains readable by design |
| T32–T39 | Recurring, coupons, loyalty, KOT/split, overlapping bookings, workshop, late rental, short component | Deferred with those modules |
| T40–T45 | Offline sale survival, replay, stock conflict, lease quarantine, stale price, quota | Not implemented — online-only release, labelled in UI |
| T46 | Print cancel/failure → one invoice, safe reprint | Partial: printing never posts; print log implemented; hardware test deferred |
| T47 | Hostile CSV import | Deferred (no importer); CSV export is formula-injection safe |
| T48 | Export denied after role change | Implemented by permission check; not automated |
| T49 | Shift discrepancy + refunds reviewed | Partial: shift close and cash refund link automated; review queue deferred |
| T50 | Backup restore reconciles | Not run (see operations) |
| T51 | Tenant switch/logout leaves no stale cache | By design: no tenant data cached client-side; SW caches only static shell; not automated |
| T52 | No secrets/PII in logs | By review; logs contain correlation ids/codes only; not formally audited |
| T53 | External order replay/malicious payload | Deferred |
| T54 | Returns use original price/cost | Automated |
| T55 | Currency precision; FX accounting | Precision automated; FX deferred |
| T56 | Multi-registration numbering | Deferred (single registration) |
| T57 | Support access expiry/revoke | Deferred |
| T58 | Restore with pending outbox | Deferred |

## Manual / exploratory checks run during development

- Seed walkthrough (service layer): two tenants, five retail sales, two returns, draft, goods receipt → bill → payment, wastage adjustment, two food sales. Seed assertions in SQL: 29 journals balanced, trial balance 0.0000, stock balances equal ledger sums, AR control 2097.45 = customer dues 1807.45 (Vivek) + 290.00 (Karthik).
- Demo data cross-check: DEMO-RETAIL cash sale INV/…/000001 total 177.40 with change 22.60; split-tender credit sale 3260.25 with 2160.25 balance; IGST sale 823.64; B2B credit note 352.80 reducing the balance to 1807.45; walk-in cash refund 53.10; supplier bill 5460.00 + 617.50 input GST; after part payment the balance is 5077.50.
- Role-based UI browsing was implemented by permission/module gates; a formal Playwright/pytest E2E suite, device-lab tests, accessibility audit, load test and restore drill are **not** part of this delivery.

## Not yet covered by automation

Browser E2E journeys, accessibility (axe/screen reader), responsive visual regression, load/performance targets, real printer/scanner tests, RLS/raw-SQL isolation, migration empty/upgrade tests, secrets scanning, dependency audit and backup/restore. These are listed as release gates in `docs/phased-checklist.md`.

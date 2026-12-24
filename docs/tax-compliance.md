# Tax compliance notes (India GST first)

This is an engineering description of what the software computes. It is **not tax advice**. Rates, classifications (HSN/SAC), place-of-supply determinations and accounting treatment must be reviewed by a qualified tax professional before production use. The tax pack was written from the specification and public GST concepts; no government portal was contacted or tested in this environment.

## Implemented behaviour

| Topic | Behaviour |
|---|---|
| Registration | Tenant GSTIN is optional. If absent, documents are **bills of supply** with no GST (series `BOS`). If present it is validated offline: 15-character format, known GST state code, `Z` at position 14 and the mod-36 check digit. |
| Document type | `tax_invoice` when registered (even at 0% or for exempt lines); `bill_of_supply` when unregistered. Draft invoices are unnumbered and carry no accounting effect. |
| Tax classes | Tenant-scoped catalogue classes: GST 0/5/12/18/28%, exempt, nil-rated, non-GST supply. Each item chooses one class; the class name, rate and HSN/SAC are snapshotted on invoice lines. |
| Place of supply | Default: seller branch state. If the customer has a recorded state different from the branch, the supply is inter-state → **IGST**; otherwise intra-state → **CGST + SGST** (CGST = round(tax/2), SGST = tax − CGST). A customer without a state is treated as intra-state (counter B2C) and the snapshot records that reason. There is no separate ship-to/place-of-supply override yet. |
| Inclusive vs exclusive | Tenant-level setting (`prices_include_tax`), snapshotted on each invoice. Exclusive: taxable = net, tax = round2(net × rate). Inclusive: taxable = round2(net ÷ (1 + rate)), tax = net − taxable. Both paths are covered by unit vectors (110 at 10% → 100 + 10; 1150 at 10% → 115). |
| Discounts | Invoice-level percent or amount discount, allocated pro-rata by gross in integer paise with largest-remainder tie-break by line index. Tax is computed after discount. Revenue is recorded net of discounts. Reason is mandatory; discount above the tenant threshold needs `sales.discount.override`. |
| Exempt / nil / non-GST | Included in the taxable base summary as `exempt_total` with zero tax; treatment kind is stored per line and aggregated in `invoice_tax_lines`; shown separately in reports and on the printed invoice. |
| Rounding | Optional whole-unit rounding of the invoice grand total, stored in its own `rounding_adjustment` column and posted to a dedicated rounding account. Default is no rounding. |
| Negative lines | Not allowed in this slice; price/tax rows are non-negative. Returns are separate documents. |
| Immutability & snapshots | Issued invoices and credit notes cannot be changed. Each invoice stores seller snapshot (name, GSTIN, state, address, doc type, supply type, reason, pricing policy, currency), customer snapshot, line snapshots (name, SKU, HSN/SAC, unit, price, tax name/rate/treatment, discount allocation, cost), tax-line snapshot and pricing engine version + hash. |
| Numbering | Series per document type and fiscal year (`INV`, `BOS`, `CN`, `GRN`, `PBILL`) allocated inside the posting transaction; unique per tenant. No gaps are manufactured; no numbering is shared across tenants. A single GST registration per tenant is assumed, so there is no registration-wise series yet. |
| Credit notes | Linked to the original invoice; carry their own number, date, reason and tax snapshot. Only returnable quantities on that invoice may be credited. Tax is reversed at the original rate; restocked cost is reversed from COGS. A credit note is not a refund; refunds are separate money movements. |
| Rounding edge on returns | Partial returns prorate each component (multiply, then divide, round half-up) and clamp to the remaining amount; the final return of the remainder takes the exact residual. Invoice-level rounding adjustments are not reallocated on returns. |
| Reports | A **working summary**: taxable bases and CGST/SGST/IGST net of credit notes, by rate and treatment. No HSN/SAC summary sheet, no GSTR-1/3B/2B reconciliation, no filing. |
| Time zone & dates | Business date and due dates are derived from the branch/tenant IANA zone (default `Asia/Kolkata`); fiscal year April–March; monthly periods. |

## Regulatory status

The schema has `commercial_status` semantics (`Draft` → `Issued`) and the finalise response carries `regulatoryStatus`:

- `NotApplicable` — B2C/walk-in, bills of supply and all draft documents.
- `ManualReview` — B2B tax invoices (customer GSTIN present). No IRN is generated; no QR is fabricated; the printed document says e-invoice/IRN is not generated and the UI warns to treat clearance as pending manual review.

No IRP/GSTN integration, IRN/QR/acknowledgement storage, cancellation window handling, e-way bill, or provider inquiry exists. Only `NotApplicable` and `ManualReview` are emitted; the other states in the domain vocabulary (`RequiredPending`, `SubmittedUnknown`, `Accepted`, `Rejected`, `CancellationPending`, `Cancelled`) are reserved for the integration phase. Payment QR codes and authority QR codes are not produced.

## Not implemented / not claimed

- E-invoice (IRP), e-way bill, GSTR exports, HSN summary, reverse charge, composition, SEZ/export zero-rating, TDS/TCS, input tax reconciliation, GSTIN verification against the GSTN, multiple registrations/place-of-supply overrides, state-wise series, effective-dated rate rule packs, compounding cess.
- International tax packs. Onboarding currently accepts India only; countries other than India are refused rather than half-supported.
- Any representation that output is filed, certified, audited or accepted by an authority. Reports are management information; the P&L is not a statutory statement.

## Operational cautions

- Changing the GSTIN/state or inclusive flag affects only future documents; issued invoices keep snapshots. Mid-year registration changes are not versioned as separate registrations.
- Purchase bills from unregistered suppliers record no input tax; enter the negotiated cost accordingly. Input tax is not split by CGST/SGST/IGST accounts yet (one `Input GST (credit)` account).
- Service/untracked item cost is not posted as COGS; margin reports say so.
- Negative/zero-value invoices are unusual; zero-value bills are possible and post no journal only if there is nothing to post (calls with zero totals create no journal lines).
- The e-invoice threshold, rates and return due dates change; nothing is hard-coded as a legal threshold in this release except the tax-class rates chosen by the tenant.

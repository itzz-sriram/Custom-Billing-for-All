import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoiceLines, invoiceTaxLines, invoices } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { getTenantAppearance } from "@/lib/services/appearance";
import { can } from "@/lib/actor";
import { isUuid } from "@/lib/ids";
import { D, formatMoney, amountInWords, formatQty, pctText } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PageHeader, Notice, Chip, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import {
  PrintControls,
  FinalizeDraftButton,
  DiscardDraftButton,
  RecordInvoicePaymentForm,
  ReturnLinesForm,
  type ReturnableLine,
} from "@/components/invoice/InvoiceActions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice" };

type SellerSnap = {
  name?: string; tradeName?: string; gstin?: string | null; stateCode?: string; stateName?: string;
  addressLine?: string | null; city?: string | null; pincode?: string | null; taxReason?: string;
};
type CustomerSnap = { name?: string; gstin?: string | null; stateCode?: string | null; stateName?: string | null; billingAddress?: string | null };

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  if (!isUuid(id)) notFound();
  const tenantId = actor.tenantId;

  if (!(can(actor, "invoices.read") || can(actor, "sales.read"))) {
    return (
      <div>
        <PageHeader eyebrow="Sell" title="Invoice" />
        <Notice tone="warn">Your role does not allow viewing invoice documents.</Notice>
      </div>
    );
  }

  const invRows = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.tenantId, tenantId), eq(invoices.id, id)))
    .limit(1);
  const invoice = invRows[0];
  if (!invoice) notFound();

  const lineRows = await db
    .select()
    .from(invoiceLines)
    .where(and(eq(invoiceLines.tenantId, tenantId), eq(invoiceLines.invoiceId, invoice.id)))
    .orderBy(asc(invoiceLines.lineNo));
  const taxRows = await db
    .select()
    .from(invoiceTaxLines)
    .where(and(eq(invoiceTaxLines.tenantId, tenantId), eq(invoiceTaxLines.invoiceId, invoice.id)));

  const paidRes = await db.execute(sql`
    select coalesce(sum(amount), 0)::text as paid from payment_allocations
    where tenant_id = ${tenantId} and invoice_id = ${invoice.id}
  `);
  const paid = D((paidRes.rows as { paid: string }[])[0]?.paid ?? "0");

  const cnRes = await db.execute(sql`
    select cn.id, cn.number, cn.note_date::text as note_date, cn.reason, cn.grand_total::text as grand_total,
           cn.tax_total::text as tax_total, cn.taxable_total::text as taxable_total, cn.refund_amount::text as refund_amount,
           cn.refund_method, cn.cogs_reversed::text as cogs_reversed, cn.issued_at
    from credit_notes cn where cn.tenant_id = ${tenantId} and cn.invoice_id = ${invoice.id}
    order by cn.issued_at
  `);
  const creditNotes = cnRes.rows as {
    id: string; number: string; note_date: string; reason: string; grand_total: string; tax_total: string;
    taxable_total: string; refund_amount: string; refund_method: string; cogs_reversed: string; issued_at: string;
  }[];
  const credited = creditNotes.reduce((acc, cn) => acc.plus(cn.grand_total), D(0));
  const refunded = creditNotes.reduce((acc, cn) => acc.plus(cn.refund_amount), D(0));
  const balance = D(invoice.grandTotal).minus(paid).minus(credited).plus(refunded);

  const cnLineRows = creditNotes.length
    ? await db.execute(sql`
        select cnl.credit_note_id, cnl.sku, cnl.item_name, cnl.quantity::text as quantity, cnl.unit_code,
               cnl.line_total::text as line_total, cnl.disposition, cnl.restock
        from credit_note_lines cnl
        where cnl.tenant_id = ${tenantId} and cnl.credit_note_id in (${sql.join(creditNotes.map((c) => sql`${c.id}`), sql`, `)})
        order by cnl.created_at
      `)
    : { rows: [] };
  const cnLines = cnLineRows.rows as { credit_note_id: string; sku: string; item_name: string; quantity: string; unit_code: string; line_total: string; disposition: string; restock: boolean }[];

  const paymentsRes = await db.execute(sql`
    select p.id, p.method, p.amount::text as amount, p.reference, p.received_at, p.type, p.confirmation_source
    from payments p join payment_allocations pa on pa.payment_id = p.id
    where pa.tenant_id = ${tenantId} and pa.invoice_id = ${invoice.id}
    order by p.received_at
  `);
  const receipts = paymentsRes.rows as { id: string; method: string; amount: string; reference: string | null; received_at: string; type: string; confirmation_source: string }[];

  const returnsRes = await db.execute(sql`
    select il.id, il.sku, il.item_name, il.unit_code, il.quantity::text as quantity, il.unit_price::text as unit_price,
           coalesce((select sum(cnl.quantity) from credit_note_lines cnl where cnl.invoice_line_id = il.id), 0)::text as returned
    from invoice_lines il where il.tenant_id = ${tenantId} and il.invoice_id = ${invoice.id} order by il.line_no
  `);
  const returnable: ReturnableLine[] = (returnsRes.rows as { id: string; sku: string; item_name: string; unit_code: string; quantity: string; unit_price: string; returned: string }[])
    .map((r) => ({
      id: r.id,
      sku: r.sku,
      itemName: r.item_name,
      unitCode: r.unit_code,
      returnable: D(r.quantity).minus(r.returned).toFixed(3).replace(/\.?0+$/, ""),
      unitPrice: r.unit_price,
    }))
    .filter((l) => D(l.returnable).gt(0));

  const timelineRes = can(actor, "audit.read")
    ? await db.execute(sql`
        select action, summary, actor_name, created_at from audit_events
        where tenant_id = ${tenantId} and entity_type = 'invoice' and entity_id = ${invoice.id}
        order by created_at desc limit 12
      `)
    : { rows: [] };
  const timeline = timelineRes.rows as { action: string; summary: string; actor_name: string; created_at: string }[];

  const appearance = await getTenantAppearance(tenantId);

  const seller = (invoice.sellerSnapshot ?? {}) as SellerSnap;
  const customer = (invoice.customerSnapshot ?? {}) as CustomerSnap;
  const isDraft = invoice.status === "draft";
  const isTaxInvoice = invoice.docType === "tax_invoice";
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, invoice.currency);
  const printPerms = {
    finalize: can(actor, "sales.finalize") && actor.modules.includes("invoices"),
    discard: can(actor, "sales.draft.create"),
    pay: can(actor, "payments.record") && actor.modules.includes("invoices"),
    ret: can(actor, "returns.create") && actor.modules.includes("invoices"),
    refund: can(actor, "refunds.approve"),
  };
  const reg = !isDraft && invoice.docType === "tax_invoice" && invoice.customerGstin ? "ManualReview" : "NotApplicable";

  return (
    <div>
      <div className="no-print">
        <PageHeader
          eyebrow="Sell"
          title={isDraft ? "Draft invoice" : invoice.number ?? "Invoice"}
          description={
            isDraft
              ? "A draft has no number and no accounting effect. Finalising re-prices from the live catalogue and rejects the change if anything moved."
              : "Issued documents are immutable snapshots. Corrections are made only through credit notes; printing never re-posts anything."
          }
          actions={
            <Link href={`${base}/invoices`} className="btn btn-outline btn-sm">
              <Icon name="chevron" className="h-4 w-4 rotate-180" /> All invoices
            </Link>
          }
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <article
            id="print-doc"
            className={`doc print-doc mx-auto w-full ${appearance.invoiceTemplate === "compact" ? "max-w-[740px] p-5 text-[0.92em]" : "max-w-[840px] p-6 sm:p-8"}`}
          >
            <PrintControls tenantSlug={tenantSlug} invoiceId={invoice.id} issued={!isDraft} />

            <header className="flex flex-col justify-between gap-5 sm:flex-row">
              <div className="min-w-0">
                <div className="flex items-start gap-3">
                  {appearance.logoDataUrl && appearance.showLogoOnInvoice ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={appearance.logoDataUrl}
                      alt={seller.name ?? actor.tenantName}
                      className="h-12 w-12 shrink-0 rounded-lg border border-[#e2dcd0] object-cover"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <p className="doc-title text-2xl leading-tight text-[#111]">{seller.name ?? appearance.brandName ?? actor.tenantName}</p>
                    {appearance.receiptHeader ? (
                      <p className="mt-0.5 text-[0.74rem] text-[#555]">{appearance.receiptHeader}</p>
                    ) : null}
                    {seller.tradeName && seller.tradeName !== seller.name ? <p className="text-[0.8rem] text-[#444]">{seller.tradeName}</p> : null}
                  </div>
                </div>
                <p className="mt-2 text-[0.8rem] leading-relaxed text-[#444]">
                  {[seller.addressLine, seller.city, seller.pincode].filter(Boolean).join(", ") || "Address not recorded"}
                </p>
                <p className="mt-1 text-[0.78rem] text-[#444]">
                  {seller.gstin ? (
                    <>GSTIN <span className="mono">{seller.gstin}</span> · State {seller.stateCode} {seller.stateName}</>
                  ) : (
                    <>Unregistered business · no GST charged</>
                  )}
                </p>
              </div>
              <div className="shrink-0 sm:text-right">
                <p className="doc-title text-xl font-semibold tracking-[0.06em] text-[#111]">
                  {isDraft ? "DRAFT" : isTaxInvoice ? "TAX INVOICE" : "BILL OF SUPPLY"}
                </p>
                <p className="mono mt-1 text-[0.92rem] font-semibold text-[#111]">{invoice.number ?? "Unnumbered draft"}</p>
                <p className="mt-1 text-[0.78rem] text-[#444]">Date {formatDate(invoice.invoiceDate)}</p>
                <p className="text-[0.78rem] text-[#444]">
                  Place of supply {invoice.placeOfSupplyState ?? "—"}
                  {invoice.supplyType !== "none" ? ` · ${invoice.supplyType === "inter" ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}` : " · no GST"}
                </p>
                {invoice.dueDate ? <p className="text-[0.78rem] text-[#444]">Due {formatDate(invoice.dueDate)}</p> : null}
              </div>
            </header>

            <div className="rule-dotted my-5 h-px opacity-60" />

            {isDraft ? (
              <p className="mb-5 rounded-md border border-dashed border-[#b9b2a4] bg-[#faf7f0] px-3 py-2 text-[0.78rem] text-[#5a5142]">
                DRAFT — not a valid tax invoice. It has not been numbered and no stock, tax or ledger entry exists until it is finalised.
              </p>
            ) : null}

            <section className="flex flex-col justify-between gap-4 sm:flex-row">
              <div>
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#666]">Billed to</p>
                <p className="mt-1 text-[0.95rem] font-semibold text-[#111]">{customer.name ?? invoice.customerName}</p>
                {customer.billingAddress ? <p className="mt-0.5 max-w-xs text-[0.8rem] leading-relaxed text-[#444]">{customer.billingAddress}</p> : null}
                {customer.gstin ? (
                  <p className="mt-1 text-[0.78rem] text-[#444]">
                    GSTIN <span className="mono">{customer.gstin}</span> · State {customer.stateCode} {customer.stateName}
                  </p>
                ) : (
                  <p className="mt-1 text-[0.78rem] text-[#444]">Unregistered / B2C buyer{customer.stateCode ? ` · State ${customer.stateCode}` : ""}</p>
                )}
              </div>
              <div className="text-[0.78rem] text-[#444] sm:text-right">
                <p>Source: {invoice.source === "pos" ? "counter sale" : "manual invoice"}</p>
                <p>Currency: {invoice.currency}</p>
                <p>Pricing engine: {invoice.pricingVersion}</p>
              </div>
            </section>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[0.8rem] text-[#111]">
                <thead>
                  <tr className="border-y border-[#d8d3c8] text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#666]">
                    <th className="no-thermal py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Item</th>
                    <th className="no-thermal py-2 pr-2">HSN/SAC</th>
                    <th className="py-2 pr-2 text-right">Qty</th>
                    <th className="py-2 pr-2 text-right">Rate</th>
                    <th className="py-2 pr-2 text-right">Taxable</th>
                    <th className="no-thermal py-2 pr-2 text-right">GST</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lineRows.map((line) => (
                    <tr key={line.id} className="border-b border-[#efebe2] align-top">
                      <td className="no-thermal py-2 pr-2 text-[#666]">{line.lineNo}</td>
                      <td className="py-2 pr-2">
                        <span className="font-medium">{line.itemName}</span>
                        <span className="mt-0.5 block text-[0.7rem] text-[#666]">
                          {line.sku}
                          {line.taxTreatment === "taxable" && D(line.taxAmount).gt(0)
                            ? ` · ${line.taxName} ${pctText(line.taxRate)}%`
                            : line.taxTreatment === "taxable"
                              ? " · 0% taxable"
                              : ` · ${line.taxTreatment === "non_gst" ? "Non-GST" : line.taxTreatment === "nil" ? "Nil rated" : "Exempt"}`}
                        </span>
                      </td>
                      <td className="no-thermal py-2 pr-2 text-[#444]">{line.hsnSac ?? "—"}</td>
                      <td className="num py-2 pr-2 text-right">
                        {formatQty(line.quantity)} {line.unitCode}
                      </td>
                      <td className="num py-2 pr-2 text-right">{formatMoney(line.unitPrice, invoice.currency)}</td>
                      <td className="num py-2 pr-2 text-right">{formatMoney(line.taxableAmount, invoice.currency)}</td>
                      <td className="num no-thermal py-2 pr-2 text-right">
                        {D(line.taxAmount).gt(0) ? formatMoney(line.taxAmount, invoice.currency) : "—"}
                      </td>
                      <td className="num py-2 text-right font-medium">{formatMoney(line.lineTotal, invoice.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-col-reverse justify-between gap-6 sm:flex-row">
              <div className="max-w-[46%] text-[0.76rem] leading-relaxed text-[#444] sm:max-w-[52%]">
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#666]">Amount in words</p>
                <p className="mt-1 text-[#111]">{amountInWords(invoice.grandTotal, invoice.currency)}</p>
                <div className="no-thermal mt-4">
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#666]">Notes &amp; terms</p>
                  <p className="mt-1">
                    {invoice.notes?.trim() ||
                      "Goods once billed are covered by the returns policy of this business. Please quote the invoice number for any query."}
                  </p>
                  <p className="mt-2 text-[0.72rem] text-[#666]">
                    {seller.taxReason ?? "GST treatment follows the seller registration and place of supply recorded on this document."}
                  </p>
                  <p className="mt-1 text-[0.72rem] text-[#666]">
                    E-invoice / IRN: {isDraft ? "not applicable (draft)" : reg === "ManualReview" ? "not generated — manual review required" : "not applicable for this document"}.
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-[320px] sm:shrink-0">
                <dl className="space-y-1.5 text-[0.84rem] text-[#111]">
                  <div className="flex justify-between gap-4"><dt className="text-[#444]">Gross value</dt><dd className="num">{fmt(invoice.subtotal)}</dd></div>
                  {D(invoice.discountTotal).gt(0) ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#444]">Discount{invoice.discountKind === "percent" ? ` (${pctText(invoice.discountValue ?? "0")}%)` : ""}</dt>
                      <dd className="num">− {fmt(invoice.discountTotal)}</dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-4"><dt className="text-[#444]">Taxable value</dt><dd className="num">{fmt(invoice.taxableTotal)}</dd></div>
                  {D(invoice.exemptTotal).gt(0) ? (
                    <div className="flex justify-between gap-4"><dt className="text-[#444]">Exempt / nil / non-GST value</dt><dd className="num">{fmt(invoice.exemptTotal)}</dd></div>
                  ) : null}
                  {taxRows.map((t) => (
                    <div key={t.id} className="flex justify-between gap-4 text-[0.78rem]">
                      <dt className="text-[#444]">
                        {t.taxTreatment === "taxable"
                          ? `${t.taxName} on ${formatMoney(t.taxableBasis, invoice.currency)}${D(t.igst).gt(0) ? " (IGST)" : " (CGST+SGST)"}`
                          : `${t.taxName}`}
                      </dt>
                      <dd className="num">{D(t.total).gt(0) ? formatMoney(t.total, invoice.currency) : formatMoney(t.taxableBasis, invoice.currency)}</dd>
                    </div>
                  ))}
                  {D(taxRows.reduce((a, t) => a.plus(t.total), D(0))).gt(0) ? (
                    <div className="flex justify-between gap-4 text-[0.78rem] text-[#666]">
                      <dt>
                        {D(invoice.taxTotal).gt(0) && D(taxRows.reduce((a, t) => a.plus(t.igst), D(0))).gt(0) ? "IGST included above" : "CGST + SGST included above"}
                      </dt>
                      <dd className="num">{formatMoney(invoice.taxTotal, invoice.currency)}</dd>
                    </div>
                  ) : null}
                  {!D(invoice.roundingAdjustment).eq(0) ? (
                    <div className="flex justify-between gap-4"><dt className="text-[#444]">Rounding</dt><dd className="num">{fmt(invoice.roundingAdjustment)}</dd></div>
                  ) : null}
                  <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-[#d8d3c8] pt-2">
                    <dt className="doc-title text-lg font-semibold">Grand total</dt>
                    <dd className="num doc-title text-2xl font-semibold">{fmt(invoice.grandTotal)}</dd>
                  </div>
                  {!isDraft ? (
                    <>
                      <div className="flex justify-between gap-4 text-[0.8rem]"><dt className="text-[#444]">Receipts received</dt><dd className="num">{fmt(paid)}</dd></div>
                      {credited.gt(0) ? <div className="flex justify-between gap-4 text-[0.8rem]"><dt className="text-[#444]">Credit notes</dt><dd className="num">− {fmt(credited)}</dd></div> : null}
                      {refunded.gt(0) ? <div className="flex justify-between gap-4 text-[0.8rem]"><dt className="text-[#444]">Refunds paid</dt><dd className="num">+ {fmt(refunded)}</dd></div> : null}
                      <div className="flex justify-between gap-4 border-t border-[#d8d3c8] pt-1.5 font-semibold">
                        <dt>{balance.gt("0.004") ? "Balance due" : balance.lt("-0.004") ? "Customer credit" : "Balance"}</dt>
                        <dd className="num">{fmt(balance.abs())}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
              </div>
            </div>

            {!isDraft && creditNotes.length > 0 ? (
              <div className="mt-5 rounded-md border border-[#d8d3c8] px-3 py-2 text-[0.76rem] text-[#444]">
                <span className="font-semibold text-[#111]">Credit notes against this invoice:</span>{" "}
                {creditNotes.map((cn) => `${cn.number} (${formatMoney(cn.grand_total, invoice.currency)}, refund ${formatMoney(cn.refund_amount, invoice.currency)})`).join("; ")}
              </div>
            ) : null}

            <div className="mt-8 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
              <div className="max-w-md space-y-1 text-[0.68rem] leading-relaxed text-[#777]">
                {appearance.receiptFooter ? <p className="font-medium text-[#333]">{appearance.receiptFooter}</p> : null}
                <p className="no-thermal">
                  Computer-generated document. No physical signature is required. This is a snapshot: later price or tax
                  changes never alter it. Powered by Universal Billing.
                </p>
              </div>
              <div className="text-right text-[0.76rem] text-[#444]">
                <p className="mb-8">For {seller.name ?? actor.tenantName}</p>
                <p className="rule-dotted h-px w-44 opacity-60 sm:ml-auto" />
                <p className="mt-1">Authorised signatory</p>
              </div>
            </div>
          </article>
        </div>

        <aside className="no-print space-y-4">
          <div className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Position</p>
                <p className="num mt-1 text-3xl font-semibold text-ink">
                  {isDraft ? "Draft" : fmt(balance.abs())}
                </p>
                <p className="mt-1 text-[0.76rem] text-ink-faint">
                  {isDraft ? "No accounting or stock effect yet" : balance.gt("0.004") ? "Still to be collected on this document" : balance.lt("-0.004") ? "Credit held for the customer" : "Nothing outstanding"}
                </p>
              </div>
              {isDraft ? <Chip tone="amber">Draft</Chip> : balance.gt("0.004") ? <Chip tone="amber">Open</Chip> : <Chip tone="green">Settled</Chip>}
            </div>
            <dl className="mt-4 space-y-2 border-t border-[#efebe2] pt-3 text-[0.82rem]">
              <div className="flex justify-between gap-3"><dt className="text-ink-faint">Commercial</dt><dd>{isDraft ? "Draft" : "Issued"}</dd></div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-faint">Regulatory</dt>
                <dd>{isDraft ? "Not applicable" : reg === "ManualReview" ? "Manual review required" : "Not applicable"}</dd>
              </div>
              <div className="flex justify-between gap-3"><dt className="text-ink-faint">Type</dt><dd>{isTaxInvoice ? "Tax invoice" : "Bill of supply"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-faint">Fiscal year</dt><dd>{invoice.fiscalYear}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-faint">Cost of goods (inventory)</dt><dd className="num">{fmt(invoice.cogsTotal)}</dd></div>
            </dl>
            {!isDraft && reg === "ManualReview" ? (
              <Notice tone="warn" className="mt-4">
                This is a B2B tax invoice. E-invoice/IRN clearance is <strong>not</strong> generated by this release. Treat
                regulatory status as pending manual review; do not present it as cleared.
              </Notice>
            ) : null}
            {!invoice.costComplete ? (
              <Notice tone="info" className="mt-3">
                Some items on this invoice have no recorded cost. Margin reports will flag them as incomplete instead of
                assuming a margin.
              </Notice>
            ) : null}
          </div>

          {isDraft ? (
            <div className="card space-y-3 p-5">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Draft actions</p>
              {printPerms.finalize ? (
                <FinalizeDraftButton tenantSlug={tenantSlug} invoiceId={invoice.id} />
              ) : (
                <Notice tone="info">Finalising needs sales.finalize. A manager, accountant or owner can issue this draft.</Notice>
              )}
              <p className="hint">
                Finalising recomputes prices and tax from the current catalogue. If anything changed, you get a 409
                PRICE_CHANGED with both totals, never a silent re-price. The customer must be within their credit limit;
                any balance stays on their account.
              </p>
              {printPerms.discard ? <DiscardDraftButton tenantSlug={tenantSlug} invoiceId={invoice.id} /> : null}
            </div>
          ) : (
            <>
              {balance.gt("0.004") && printPerms.pay ? (
                <div className="card p-5">
                  <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Record a receipt</p>
                  <RecordInvoicePaymentForm tenantSlug={tenantSlug} invoiceId={invoice.id} balance={balance.toFixed(2)} currency={invoice.currency} />
                </div>
              ) : balance.gt("0.004") ? (
                <Notice tone="info">A user with payments.record (cashier, accountant, manager or owner) can record a receipt against this balance.</Notice>
              ) : null}

              {printPerms.ret && returnable.length > 0 ? (
                <div className="card p-5">
                  <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Return items / credit note</p>
                  <ReturnLinesForm tenantSlug={tenantSlug} invoiceId={invoice.id} lines={returnable} canRefund={printPerms.refund} currency={invoice.currency} />
                </div>
              ) : null}

              {receipts.length > 0 ? (
                <div className="card p-5">
                  <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Receipts on this document</p>
                  <ul className="space-y-2.5 text-sm">
                    {receipts.map((r) => (
                      <li key={r.id} className="flex items-start justify-between gap-3 border-b border-[#efebe2] pb-2.5 last:border-b-0 last:pb-0">
                        <span>
                          <span className="font-medium capitalize">{r.method}</span>
                          {r.reference ? <span className="ml-1.5 text-[0.72rem] text-ink-faint">{r.reference}</span> : null}
                          <span className="block text-[0.7rem] text-ink-faint">
                            {formatDateTime(r.received_at, actor.timezone)} · manually recorded
                          </span>
                        </span>
                        <span className="num font-medium">{fmt(r.amount)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="hint mt-2">Manually recorded tenders are distinct from gateway-verified payments; no gateway is connected in this release.</p>
                </div>
              ) : null}
            </>
          )}

          {creditNotes.length > 0 ? (
            <div className="card p-5">
              <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Credit notes</p>
              <div className="space-y-3">
                {creditNotes.map((cn) => (
                  <div key={cn.id} className="rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="mono text-[0.8rem] font-semibold text-ink">{cn.number}</p>
                        <p className="text-[0.7rem] text-ink-faint">{formatDate(cn.note_date)} · {cn.reason}</p>
                      </div>
                      <span className="num text-sm font-semibold">{fmt(cn.grand_total)}</span>
                    </div>
                    <ul className="mt-2 space-y-1 text-[0.74rem] text-ink-soft">
                      {cnLines.filter((l) => l.credit_note_id === cn.id).map((l, index) => (
                        <li key={`${cn.id}-${index}`} className="flex justify-between gap-3">
                          <span>
                            {formatQty(l.quantity)} {l.unit_code} × {l.item_name} ·{" "}
                            {l.disposition === "restock" ? "restocked" : l.disposition.replace("_", " ")}
                          </span>
                          <span className="num">{fmt(l.line_total)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[0.72rem] text-ink-faint">
                      GST reversed {fmt(cn.tax_total)} · inventory back {fmt(cn.cogs_reversed)} ·{" "}
                      {D(cn.refund_amount).gt(0) ? `refund ${fmt(cn.refund_amount)} by ${cn.refund_method}` : "no refund; credit applied"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {can(actor, "audit.read") ? (
            <div className="card p-5">
              <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Document timeline</p>
              {timeline.length === 0 ? (
                <p className="text-sm text-ink-faint">No audit entries recorded for this document yet.</p>
              ) : (
                <ol className="space-y-3">
                  {timeline.map((event, index) => (
                    <li key={`${event.created_at}-${index}`} className="border-b border-[#efebe2] pb-3 last:border-b-0 last:pb-0">
                      <p className="text-[0.8rem] leading-snug text-ink">{event.summary}</p>
                      <p className="mt-1 text-[0.7rem] text-ink-faint">
                        {event.actor_name} · {formatDateTime(event.created_at, actor.timezone)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}
        </aside>
      </div>
      <div className="no-print mt-8">
        <SectionTitle title="What this document does not do" />
        <p className="max-w-3xl text-[0.78rem] leading-relaxed text-ink-faint">
          It does not file GST returns or generate an IRN/e-way bill. Regulatory status is recorded per document and
          labelled; a manual-review flag means a human must complete clearance outside Universal Billing in this
          release. Printer output is produced through the browser print dialog; nothing is sent to a printer or cash
          drawer directly.
        </p>
      </div>
    </div>
  );
}

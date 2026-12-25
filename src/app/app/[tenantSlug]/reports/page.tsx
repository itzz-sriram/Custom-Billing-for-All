import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Stat, Chip, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { D, formatMoney, formatQty } from "@/lib/money";
import { MONTH_NAMES, daysBetween, formatDate, isValidDateString, startOfMonth } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reports" };

const BUCKETS = ["0–30 days", "31–60 days", "61–90 days", "Over 90 days"] as const;

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const sp = await searchParams;
  const tenantId = actor.tenantId;
  const branchId = actor.branchId;

  if (!can(actor, "reports.read")) {
    return (
      <div>
        <PageHeader eyebrow="Insight" title="Reports" />
        <Notice tone="warn">Your role does not include viewing reports.</Notice>
      </div>
    );
  }

  const today = actor.businessDate;
  const defaultFrom = startOfMonth(today);
  const rawFrom = typeof sp.from === "string" && isValidDateString(sp.from) ? sp.from : defaultFrom;
  const rawTo = typeof sp.to === "string" && isValidDateString(sp.to) ? sp.to : today;
  const from = rawFrom <= rawTo ? rawFrom : rawTo;
  const to = rawFrom <= rawTo ? rawTo : rawFrom;
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, actor.currency);
  const showMargin = can(actor, "catalog.cost.read");
  const showStock = actor.modules.includes("inventory") && can(actor, "inventory.read");
  const showStockValue = showStock && showMargin;

  const totalsRes = await db.execute(sql`
    select
      (select count(*)::int from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date) as bills,
      (select coalesce(sum(taxable_total + exempt_total),0)::text from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date) as net_sales,
      (select coalesce(sum(grand_total),0)::text from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date) as gross_billed,
      (select coalesce(sum(tax_total),0)::text from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date) as output_tax,
      (select coalesce(sum(grand_total),0)::text from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId} and note_date between ${from}::date and ${to}::date) as credit_notes,
      (select count(*)::int from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId} and note_date between ${from}::date and ${to}::date) as credit_note_count,
      (select coalesce(sum(cogs_total),0)::text from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date) as cogs,
      (select coalesce(sum(cogs_reversed),0)::text from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId} and note_date between ${from}::date and ${to}::date) as cogs_reversed,
      (select count(*)::int from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date and cost_complete = false) as incomplete_cost,
      (select coalesce(sum(taxable_total),0)::text from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId} and note_date between ${from}::date and ${to}::date) as returns_net
  `);
  const totals = (totalsRes.rows as Record<string, string | number>[])[0];
  const netSales = D(String(totals.net_sales)).minus(String(totals.returns_net));
  const cogsPosted = D(String(totals.cogs)).minus(String(totals.cogs_reversed));

  const dayRes = await db.execute(sql`
    select invoice_date::text as day, count(*)::int as bills,
           sum(taxable_total + exempt_total)::text as net, sum(tax_total)::text as tax, sum(grand_total)::text as gross
    from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued' and invoice_date between ${from}::date and ${to}::date
    group by invoice_date order by invoice_date desc limit 20
  `);
  const days = dayRes.rows as { day: string; bills: number; net: string; tax: string; gross: string }[];

  const itemRes = await db.execute(sql`
    select il.sku, il.item_name, il.unit_code, sum(il.quantity)::text as qty, sum(il.taxable_amount)::text as taxable,
           sum(il.tax_amount)::text as tax, sum(il.line_total)::text as total, count(distinct i.id)::int as bills
    from invoice_lines il join invoices i on i.id = il.invoice_id and i.tenant_id = il.tenant_id
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued' and i.invoice_date between ${from}::date and ${to}::date
    group by il.sku, il.item_name, il.unit_code
    order by sum(il.line_total) desc limit 8
  `);
  const items = itemRes.rows as { sku: string; item_name: string; unit_code: string; qty: string; taxable: string; tax: string; total: string; bills: number }[];

  const cashierRes = await db.execute(sql`
    select u.name as cashier_name, count(*)::int as bills, sum(i.taxable_total + i.exempt_total)::text as net, sum(i.grand_total)::text as gross
    from invoices i join users u on u.id = i.finalized_by
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued' and i.invoice_date between ${from}::date and ${to}::date
    group by u.name order by sum(i.grand_total) desc limit 10
  `);
  const cashiers = cashierRes.rows as { cashier_name: string; bills: number; net: string; gross: string }[];

  const collectRes = await db.execute(sql`
    select method,
           sum(case when type = 'customer_receipt' then amount else 0 end)::text as receipts,
           sum(case when type = 'refund' then amount else 0 end)::text as refunds,
           sum(case when type = 'supplier_payment' then amount else 0 end)::text as supplier
    from payments
    where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'confirmed'
      and (received_at at time zone ${actor.timezone})::date between ${from}::date and ${to}::date
    group by method order by method
  `);
  const collections = collectRes.rows as { method: string; receipts: string; refunds: string; supplier: string }[];

  const invTaxRes = await db.execute(sql`
    select itl.tax_name, itl.tax_treatment, itl.rate_percent::text as rate,
           sum(itl.taxable_basis)::text as basis, sum(itl.cgst)::text as cgst, sum(itl.sgst)::text as sgst, sum(itl.igst)::text as igst, sum(itl.total)::text as total
    from invoice_tax_lines itl join invoices i on i.id = itl.invoice_id
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued' and i.invoice_date between ${from}::date and ${to}::date
    group by itl.tax_name, itl.tax_treatment, itl.rate_percent
  `);
  const cnTaxRes = await db.execute(sql`
    select cnl.tax_name, cnl.tax_treatment, cnl.tax_rate::text as rate,
           sum(cnl.taxable_amount)::text as basis, sum(cnl.cgst)::text as cgst, sum(cnl.sgst)::text as sgst, sum(cnl.igst)::text as igst, sum(cnl.tax_amount)::text as total
    from credit_note_lines cnl join credit_notes cn on cn.id = cnl.credit_note_id
    where cn.tenant_id = ${tenantId} and cn.branch_id = ${branchId} and cn.note_date between ${from}::date and ${to}::date
    group by cnl.tax_name, cnl.tax_treatment, cnl.tax_rate
  `);
  type TaxRow = { taxName: string; treatment: string; rate: string; basis: ReturnType<typeof D>; cgst: ReturnType<typeof D>; sgst: ReturnType<typeof D>; igst: ReturnType<typeof D>; total: ReturnType<typeof D> };
  const taxMap = new Map<string, TaxRow>();
  for (const r of invTaxRes.rows as { tax_name: string; tax_treatment: string; rate: string; basis: string; cgst: string; sgst: string; igst: string; total: string }[]) {
    const key = `${r.tax_name}|${r.rate}|${r.tax_treatment}`;
    const cur = taxMap.get(key);
    if (cur) {
      cur.basis = cur.basis.plus(r.basis); cur.cgst = cur.cgst.plus(r.cgst); cur.sgst = cur.sgst.plus(r.sgst); cur.igst = cur.igst.plus(r.igst); cur.total = cur.total.plus(r.total);
    } else {
      taxMap.set(key, { taxName: r.tax_name, treatment: r.tax_treatment, rate: r.rate, basis: D(r.basis), cgst: D(r.cgst), sgst: D(r.sgst), igst: D(r.igst), total: D(r.total) });
    }
  }
  for (const r of cnTaxRes.rows as { tax_name: string; tax_treatment: string; rate: string; basis: string; cgst: string; sgst: string; igst: string; total: string }[]) {
    const key = `${r.tax_name}|${r.rate}|${r.tax_treatment}`;
    const cur = taxMap.get(key);
    if (cur) {
      cur.basis = cur.basis.minus(r.basis); cur.cgst = cur.cgst.minus(r.cgst); cur.sgst = cur.sgst.minus(r.sgst); cur.igst = cur.igst.minus(r.igst); cur.total = cur.total.minus(r.total);
    } else {
      taxMap.set(key, { taxName: r.tax_name, treatment: r.tax_treatment, rate: r.rate, basis: D(r.basis).negated(), cgst: D(r.cgst).negated(), sgst: D(r.sgst).negated(), igst: D(r.igst).negated(), total: D(r.total).negated() });
    }
  }
  const taxRows = Array.from(taxMap.values()).filter((t) => t.basis.plus(t.total).abs().gt("0.004"));

  const arRes = await db.execute(sql`
    select * from (
      select i.id, i.number, i.customer_name, i.invoice_date::text as invoice_date, i.currency,
             (i.grand_total
              - coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)
              - coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)
              + coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0))::text as balance
      from invoices i where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued'
    ) open_inv where balance::numeric > 0.004
    order by balance::numeric desc limit 150
  `);
  const openInvoices = (arRes.rows as { id: string; number: string; customer_name: string; invoice_date: string; currency: string; balance: string }[]).map((r) => ({ ...r, balanceDec: D(r.balance), age: Math.max(0, daysBetween(r.invoice_date, to)) }));
  const bucketTotals = BUCKETS.map((label) => ({ label, total: openInvoices.filter((r) => {
    const age = r.age;
    return label === "0–30 days" ? age <= 30 : label === "31–60 days" ? age > 30 && age <= 60 : label === "61–90 days" ? age > 60 && age <= 90 : age > 90;
  }).reduce((acc, r) => acc.plus(r.balanceDec), D(0)) }));
  const receivablesTotal = openInvoices.reduce((acc, r) => acc.plus(r.balanceDec), D(0));

  let lowStock: { item_name: string; sku: string; unit_code: string; on_hand: string; reorder: string }[] = [];
  let stockValue = "";
  if (showStock) {
    const lowRes = await db.execute(sql`
      select i.name as item_name, v.sku, i.unit_code, b.quantity::text as on_hand, v.reorder_level::text as reorder
      from stock_balances b
      join variants v on v.id = b.variant_id join items i on i.id = v.item_id
      where b.tenant_id = ${tenantId} and b.branch_id = ${branchId} and v.status = 'active' and i.status = 'active'
        and v.reorder_level > 0 and b.quantity <= v.reorder_level
      order by (b.quantity - v.reorder_level) limit 8
    `);
    lowStock = lowRes.rows as typeof lowStock;
    if (showStockValue) {
      const valRes = await db.execute(sql`
        select coalesce(sum(b.quantity * b.avg_cost), 0)::text as value
        from stock_balances b join variants v on v.id = b.variant_id join items i on i.id = v.item_id
        where b.tenant_id = ${tenantId} and b.branch_id = ${branchId} and v.status = 'active' and i.status = 'active'
      `);
      stockValue = (valRes.rows as { value: string }[])[0]?.value ?? "0";
    }
  }

  const exportHref = `/api/v1/exports/invoices?tenant=${tenantSlug}`;
  const fromLabel = formatDate(from);
  const toLabel = formatDate(to);

  return (
    <div>
      <PageHeader
        eyebrow={`Reports · ${actor.branchName}`}
        title="Reports & working summaries"
        description="Figures are computed from posted documents and journals for the selected dates. They are management information, not audited statements or GST filings."
        actions={
          <>
            {can(actor, "tenant.export") ? (
              <a href={exportHref} className="btn btn-outline btn-sm"><Icon name="arrow" className="h-4 w-4 -rotate-90" /> Invoices CSV</a>
            ) : null}
          </>
        }
      />

      <form method="get" className="card mb-5 flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label" htmlFor="rep-from">From</label>
          <input id="rep-from" type="date" name="from" defaultValue={from} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="rep-to">To</label>
          <input id="rep-to" type="date" name="to" defaultValue={to} className="field" />
        </div>
        <button type="submit" className="btn btn-primary">Update reports</button>
        <p className="hint ml-auto max-w-md text-right">Showing {fromLabel} – {toLabel}. Dates are business dates in {actor.timezone}. Default range is month to date.</p>
      </form>

      {from > today || to > today ? (
        <Notice tone="info" className="mb-5">The selected range extends past today ({formatDate(today)}). Future-dated postings are included if any exist; there are none by default.</Notice>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat tone="dark" label="Net sales (excl. GST)" value={fmt(netSales)} hint={`${totals.bills} issued bill${Number(totals.bills) === 1 ? "" : "s"} · invoices ${fmt(String(totals.net_sales))} less returns ${fmt(String(totals.returns_net))}`} />
        <Stat label="Billed to customers (incl. GST)" value={fmt(String(totals.gross_billed))} hint={`Output GST on invoices ${fmt(String(totals.output_tax))}; ${totals.credit_note_count} credit note${Number(totals.credit_note_count) === 1 ? "" : "s"} for ${fmt(String(totals.credit_notes))}`} />
        <Stat label="Inventory COGS posted" value={fmt(cogsPosted)} hint="Stock-tracked cost of goods sold less cost restored by restocked returns. Service cost is not posted here." />
        {showMargin ? (
          <Stat tone="lime" label="Gross margin (inventory)" value={fmt(netSales.minus(cogsPosted))} hint={Number(totals.incomplete_cost) > 0 ? `${totals.incomplete_cost} invoice(s) include items with no recorded cost — margin is incomplete.` : "Net sales less posted inventory COGS. Service delivery cost is excluded from both sides."} />
        ) : (
          <Stat label="Receivable outstanding" value={fmt(receivablesTotal)} hint="All issued invoices at this branch, as of now. Ageing below." />
        )}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="px-5 pb-3 pt-5"><SectionTitle title="Sales by day" description="Invoice value including GST, by business date. Returns are shown separately." /></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Day</th><th className="text-right">Bills</th><th className="text-right">Net (excl. GST)</th><th className="text-right">GST</th><th className="text-right">Gross</th></tr></thead>
              <tbody>
                {days.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No issued bills in this range.</td></tr>
                ) : days.map((d) => (
                  <tr key={d.day}>
                    <td className="whitespace-nowrap font-medium text-ink">{formatDate(d.day)}</td>
                    <td className="num text-right">{d.bills}</td>
                    <td className="num text-right">{fmt(d.net)}</td>
                    <td className="num text-right">{fmt(d.tax)}</td>
                    <td className="num text-right font-medium">{fmt(d.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="px-5 pb-3 pt-5"><SectionTitle title="Top items" description="By line value including tax. Quantities are shown in each item's stock/selling unit." /></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th className="text-right">Qty</th><th className="text-right">Taxable</th><th className="text-right">GST</th><th className="text-right">Total</th></tr></thead>
              <tbody>
                {items.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No lines sold in this range.</td></tr>
                ) : items.map((it) => (
                  <tr key={`${it.sku}-${it.unit_code}`}>
                    <td><span className="font-medium text-ink">{it.item_name}</span><span className="mt-0.5 block text-[0.7rem] text-ink-faint">{it.sku} · {it.bills} bill(s)</span></td>
                    <td className="num text-right">{formatQty(it.qty)} {it.unit_code}</td>
                    <td className="num text-right">{fmt(it.taxable)}</td>
                    <td className="num text-right">{fmt(it.tax)}</td>
                    <td className="num text-right font-medium">{fmt(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="px-5 pb-3 pt-5"><SectionTitle title="Collections by tender" description="Money received, not revenue. Manually recorded tenders; refunds and supplier payments are shown separately." /></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Method</th><th className="text-right">Customer receipts</th><th className="text-right">Refunds paid</th><th className="text-right">Supplier payments</th><th className="text-right">Net collected</th></tr></thead>
              <tbody>
                {collections.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No payments recorded in this range.</td></tr>
                ) : collections.map((c) => (
                  <tr key={c.method}>
                    <td className="font-medium capitalize text-ink">{c.method}</td>
                    <td className="num text-right">{fmt(c.receipts)}</td>
                    <td className="num text-right">{D(c.refunds).gt(0) ? `− ${fmt(c.refunds)}` : "—"}</td>
                    <td className="num text-right">{D(c.supplier).gt(0) ? fmt(c.supplier) : "—"}</td>
                    <td className="num text-right font-medium">{fmt(D(c.receipts).minus(c.refunds))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="px-5 pb-3 pt-5"><SectionTitle title="Sales by cashier / finaliser" description="Who finalised each invoice. A cashier's draft does not count until issued." /></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>User</th><th className="text-right">Bills</th><th className="text-right">Net</th><th className="text-right">Gross</th></tr></thead>
              <tbody>
                {cashiers.length === 0 ? (
                  <tr><td colSpan={4} className="py-8 text-center text-sm text-ink-faint">No issued bills in this range.</td></tr>
                ) : cashiers.map((c) => (
                  <tr key={c.cashier_name}>
                    <td className="font-medium text-ink">{c.cashier_name}</td>
                    <td className="num text-right">{c.bills}</td>
                    <td className="num text-right">{fmt(c.net)}</td>
                    <td className="num text-right font-medium">{fmt(c.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card mt-5 overflow-hidden">
        <div className="px-5 pb-3 pt-5">
          <SectionTitle title="Tax working summary (GST)" description="Taxable bases and tax by rate, net of credit notes. A working summary for review only — not a GSTR return and not a filing." />
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Treatment / rate</th><th className="text-right">Taxable basis</th><th className="text-right">CGST</th><th className="text-right">SGST</th><th className="text-right">IGST</th><th className="text-right">Tax</th></tr></thead>
            <tbody>
              {taxRows.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-sm text-ink-faint">No tax lines in this range.</td></tr>
              ) : taxRows.map((t) => (
                <tr key={`${t.taxName}-${t.rate}-${t.treatment}`}>
                  <td>
                    <span className="font-medium text-ink">{t.taxName}</span>
                    <span className="mt-0.5 block text-[0.7rem] text-ink-faint">
                      {t.treatment === "taxable" ? `${D(t.rate).toFixed(2).replace(/\.?0+$/, "")}%` : t.treatment === "exempt" ? "Exempt" : t.treatment === "nil" ? "Nil rated" : t.treatment === "non_gst" ? "Non-GST supply" : t.treatment}
                    </span>
                  </td>
                  <td className="num text-right">{fmt(t.basis)}</td>
                  <td className="num text-right">{D(t.cgst).abs().gt("0.004") ? fmt(t.cgst) : "—"}</td>
                  <td className="num text-right">{D(t.sgst).abs().gt("0.004") ? fmt(t.sgst) : "—"}</td>
                  <td className="num text-right">{D(t.igst).abs().gt("0.004") ? fmt(t.igst) : "—"}</td>
                  <td className="num text-right font-medium">{D(t.total).abs().gt("0.004") ? fmt(t.total) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-[var(--color-line)] px-5 py-3 text-[0.74rem] leading-relaxed text-ink-faint">
          Not included: HSN/SAC summary sheets, GSTR-1/3B exports, e-invoice/IRN status, reverse-charge or composition reporting. Output
          tax here is the ledger&apos;s view of posted tax, net of credit notes; have your tax professional reconcile it before any filing.
        </p>
      </section>

      <div className={`mt-5 grid gap-5 ${showStock ? "xl:grid-cols-2" : ""}`}>
        <section className="card overflow-hidden">
          <div className="px-5 pb-3 pt-5"><SectionTitle title="Receivable ageing" description="Open balances by age of invoice date at this branch. The oldest items are listed first by value." /></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Bucket</th><th className="text-right">Outstanding</th></tr></thead>
              <tbody>
                {bucketTotals.map((b) => (
                  <tr key={b.label}><td className="font-medium text-ink">{b.label}</td><td className="num text-right">{fmt(b.total)}</td></tr>
                ))}
                <tr className="font-semibold"><td>Total receivable</td><td className="num text-right">{fmt(receivablesTotal)}</td></tr>
              </tbody>
            </table>
          </div>
          <div className="border-t border-[var(--color-line)]">
            <table className="table">
              <thead><tr><th>Oldest open invoices</th><th className="text-right">Balance</th><th>Age</th></tr></thead>
              <tbody>
                {openInvoices.slice(0, 6).map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/app/${tenantSlug}/invoices/${r.id}`} className="font-medium text-ink hover:underline">{r.number}</Link><span className="mt-0.5 block text-[0.7rem] text-ink-faint">{r.customer_name} · {formatDate(r.invoice_date)}</span></td>
                    <td className="num text-right font-medium">{formatMoney(r.balance, r.currency)}</td>
                    <td className="whitespace-nowrap"><Chip tone={r.age > 60 ? "red" : r.age > 30 ? "amber" : "grey"}>{r.age} days</Chip></td>
                  </tr>
                ))}
                {openInvoices.length === 0 ? (
                  <tr><td colSpan={3} className="py-6 text-center text-sm text-ink-faint">Nothing outstanding at this branch.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        {showStock ? (
          <section className="card overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <SectionTitle title="Stock position" description="Weighted-average inventory at this branch. Low stock uses each item's reorder level." />
              {showStockValue ? (
                <p className="text-sm text-ink-soft">Stock value at cost: <span className="num font-semibold text-ink">{fmt(stockValue)}</span></p>
              ) : (
                <p className="text-[0.78rem] text-ink-faint">Stock value is shown to users with catalog.cost.read. Low-stock lines are listed below.</p>
              )}
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Low-stock item</th><th className="text-right">On hand</th><th className="text-right">Reorder at</th></tr></thead>
                <tbody>
                  {lowStock.length === 0 ? (
                    <tr><td colSpan={3} className="py-8 text-center text-sm text-ink-faint">Nothing is at or below its reorder level.</td></tr>
                  ) : lowStock.map((l) => (
                    <tr key={l.sku}>
                      <td><span className="font-medium text-ink">{l.item_name}</span><span className="mt-0.5 block text-[0.7rem] text-ink-faint">{l.sku}</span></td>
                      <td className="num text-right font-medium">{formatQty(l.on_hand)} {l.unit_code}</td>
                      <td className="num text-right text-ink-soft">{formatQty(l.reorder)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-[var(--color-line)] px-5 py-3 text-[0.74rem] leading-relaxed text-ink-faint">
              Not included: stock ageing/turnover, batch/expiry alerts and warehouse-level valuation. Stock value is the ledger&apos;s inventory balance before any year-end adjustment.
            </p>
          </section>
        ) : null}
      </div>

      <p className="mt-5 text-[0.74rem] leading-relaxed text-ink-faint">
        Export jobs (asynchronous CSV/XLSX/PDF) and scheduled email reports are not part of this release. The Invoices CSV
        export is synchronous, role-gated and limited to 5,000 rows for the whole business (all branches).
      </p>
    </div>
  );
}

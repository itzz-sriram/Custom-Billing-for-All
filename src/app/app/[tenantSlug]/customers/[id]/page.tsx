import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { isUuid } from "@/lib/ids";
import { PageHeader, Stat, Notice, Chip, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { D, formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { stateName } from "@/lib/india";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Customer" };

export default async function CustomerDetailPage({ params }: { params: Promise<{ tenantSlug: string; id: string }> }) {
  const { tenantSlug, id } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  if (!can(actor, "customers.read")) {
    return (
      <div>
        <PageHeader eyebrow="Relationships" title="Customer" />
        <Notice tone="warn">Your role does not include viewing customer records.</Notice>
      </div>
    );
  }
  if (!isUuid(id)) notFound();
  const rows = await db.select().from(customers).where(and(eq(customers.tenantId, actor.tenantId), eq(customers.id, id))).limit(1);
  const customer = rows[0];
  if (!customer) notFound();
  const tenantId = actor.tenantId;

  const sumRes = await db.execute(sql`
    select
      coalesce((select sum(i.grand_total) from invoices i where i.customer_id = ${customer.id} and i.tenant_id = ${tenantId} and i.status = 'issued'), 0)::text as invoiced,
      coalesce((select sum(pa.amount) from payment_allocations pa join invoices i on i.id = pa.invoice_id where i.customer_id = ${customer.id} and i.tenant_id = ${tenantId}), 0)::text as paid,
      coalesce((select sum(cn.grand_total) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.customer_id = ${customer.id} and i.tenant_id = ${tenantId}), 0)::text as credited,
      coalesce((select sum(cn.refund_amount) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.customer_id = ${customer.id} and i.tenant_id = ${tenantId}), 0)::text as refunded
  `);
  const sums = (sumRes.rows as { invoiced: string; paid: string; credited: string; refunded: string }[])[0];
  const balance = D(sums.invoiced).minus(sums.paid).minus(sums.credited).plus(sums.refunded);

  const invRes = await db.execute(sql`
    select i.id, i.number, i.invoice_date::text as invoice_date, i.doc_type, i.grand_total::text as grand_total, i.currency,
           coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)::text as paid,
           coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)::text as credited,
           coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0)::text as refunded
    from invoices i where i.tenant_id = ${tenantId} and i.customer_id = ${customer.id} and i.status = 'issued'
    order by i.invoice_date desc, i.created_at desc limit 30
  `);
  const invoices = invRes.rows as { id: string; number: string | null; invoice_date: string; doc_type: string; grand_total: string; currency: string; paid: string; credited: string; refunded: string }[];

  const payRes = await db.execute(sql`
    select p.id, p.type, p.method, p.direction, p.amount::text as amount, p.reference, p.received_at, p.confirmation_source
    from payments p where p.tenant_id = ${tenantId} and p.customer_id = ${customer.id}
    order by p.received_at desc limit 20
  `);
  const payments = payRes.rows as { id: string; type: string; method: string; direction: string; amount: string; reference: string | null; received_at: string; confirmation_source: string }[];
  const showCredit = can(actor, "sales.credit.approve");
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, actor.currency);

  return (
    <div>
      <PageHeader
        eyebrow="Customer statement"
        title={customer.name}
        description={`Everything below is recomputed from issued documents for ${actor.branchName} and all branches of this business. No balance is stored as a mutable field.`}
        actions={
          <Link href={`${base}/customers`} className="btn btn-outline btn-sm">
            <Icon name="chevron" className="h-4 w-4 rotate-180" /> All customers
          </Link>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat tone="dark" label="Outstanding from this customer" value={fmt(balance)} hint={balance.gt("0.004") ? "Due from customer" : balance.lt("-0.004") ? "Credit the customer holds with you" : "Nothing outstanding"} />
        <Stat label="Invoiced (lifetime)" value={fmt(sums.invoiced)} hint={`${invoices.length} issued document${invoices.length === 1 ? "" : "s"} shown below`} />
        <Stat label="Receipts allocated" value={fmt(sums.paid)} hint="Manually recorded tenders; gateway payments are not enabled." />
        <Stat label="Credit notes / refunds" value={`${fmt(sums.credited)} / ${fmt(sums.refunded)}`} hint="Credit notes reduce dues; refunds paid add back to the customer's credit position." />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[330px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="card p-5">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Profile</p>
            <dl className="mt-3 space-y-2.5 text-[0.84rem]">
              <div><dt className="text-ink-faint">Phone</dt><dd className="font-medium">{customer.phone ?? "Not recorded"}</dd></div>
              <div><dt className="text-ink-faint">Email</dt><dd className="font-medium break-words">{customer.email ?? "Not recorded"}</dd></div>
              <div>
                <dt className="text-ink-faint">Tax identity</dt>
                <dd className="font-medium">{customer.gstin ? <span className="mono">{customer.gstin}</span> : "Unregistered / B2C"}</dd>
              </div>
              <div><dt className="text-ink-faint">Place of supply state</dt><dd className="font-medium">{customer.stateCode ? `${customer.stateCode} · ${stateName(customer.stateCode)}` : "Not recorded (defaults to seller state)"}</dd></div>
              {customer.billingAddress ? <div><dt className="text-ink-faint">Billing address</dt><dd className="font-medium">{customer.billingAddress}</dd></div> : null}
              {showCredit ? (
                <div><dt className="text-ink-faint">Credit limit / terms</dt><dd className="font-medium">{formatMoney(customer.creditLimit, actor.currency)} · {customer.creditDays} day{customer.creditDays === 1 ? "" : "s"}</dd></div>
              ) : null}
            </dl>
            <p className="hint mt-3">This release does not allow editing a customer from the statement. Invoices and credit notes are the source of truth; contact details are minimised and never printed beyond the invoice snapshot.</p>
          </div>
        </aside>

        <div className="space-y-6">
          <section>
            <SectionTitle title="Invoices" description="Issued documents only. Drafts are unnumbered, carry no balance and are excluded." />
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Date</th>
                      <th className="text-right">Total</th>
                      <th className="text-right">Receipts</th>
                      <th className="text-right">Credits / refunds</th>
                      <th className="text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.length === 0 ? (
                      <tr><td colSpan={6} className="py-8 text-center text-sm text-ink-faint">No issued invoices for this customer yet.</td></tr>
                    ) : (
                      invoices.map((inv) => {
                        const bal = D(inv.grand_total).minus(inv.paid).minus(inv.credited).plus(inv.refunded);
                        return (
                          <tr key={inv.id}>
                            <td>
                              <Link href={`${base}/invoices/${inv.id}`} className="font-medium text-ink hover:underline">{inv.number}</Link>
                              <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{inv.doc_type === "tax_invoice" ? "Tax invoice" : "Bill of supply"}</span>
                            </td>
                            <td className="whitespace-nowrap text-ink-soft">{formatDate(inv.invoice_date)}</td>
                            <td className="num text-right">{formatMoney(inv.grand_total, inv.currency)}</td>
                            <td className="num text-right">{formatMoney(inv.paid, inv.currency)}</td>
                            <td className="num text-right">{formatMoney(D(inv.credited).minus(inv.refunded), inv.currency)}</td>
                            <td className="num text-right font-medium">{bal.lte("0.004") ? <Chip tone="green">Settled</Chip> : formatMoney(bal, inv.currency)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section>
            <SectionTitle title="Money movements" description="Receipts and refunds recorded against this customer. Manually confirmed only." />
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Type</th>
                      <th>Method</th>
                      <th className="text-right">Amount</th>
                      <th>Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-sm text-ink-faint">No receipts or refunds recorded for this customer.</td></tr>
                    ) : (
                      payments.map((p) => (
                        <tr key={p.id}>
                          <td className="whitespace-nowrap text-[0.78rem] text-ink-soft">{formatDateTime(p.received_at, actor.timezone)}</td>
                          <td><Chip tone={p.type === "refund" ? "amber" : "green"}>{p.type === "refund" ? "Refund paid" : "Receipt"}</Chip></td>
                          <td className="text-ink-soft capitalize">{p.method}</td>
                          <td className="num text-right font-medium">{p.direction === "in" ? "" : "− "}{fmt(p.amount)}</td>
                          <td className="text-[0.76rem] text-ink-soft">{p.reference ?? "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
          <p className="text-[0.74rem] leading-relaxed text-ink-faint">
            Statements are delivered in the app only in this release: email/WhatsApp reminders and downloadable PDF
            statements are not enabled. Use the invoice pages to print or save individual documents.
          </p>
        </div>
      </div>
    </div>
  );
}

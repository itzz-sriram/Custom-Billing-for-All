import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, EmptyState, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import CustomerCreateForm from "@/components/customers/CustomerCreateForm";
import { D, formatMoney } from "@/lib/money";
import { stateName } from "@/lib/india";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Customers" };

type Row = {
  id: string; name: string; phone: string | null; gstin: string | null; state_code: string | null;
  credit_limit: string; credit_days: number; outstanding: string; gstin_country?: string;
};

export default async function CustomersPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  if (!can(actor, "customers.read")) {
    return (
      <div>
        <PageHeader eyebrow="Relationships" title="Customers" />
        <Notice tone="warn">Your role does not include viewing customer records.</Notice>
      </div>
    );
  }
  const canWrite = can(actor, "customers.write");
  const canCreditView = can(actor, "sales.credit.approve");
  const tenantId = actor.tenantId;
  const res = await db.execute(sql`
    select c.id, c.name, c.phone, c.gstin, c.state_code, c.credit_limit::text as credit_limit, c.credit_days,
      (
        coalesce((select sum(i.grand_total) from invoices i where i.customer_id = c.id and i.tenant_id = c.tenant_id and i.status = 'issued'), 0)
        - coalesce((select sum(pa.amount) from payment_allocations pa join invoices i on i.id = pa.invoice_id where i.customer_id = c.id and i.tenant_id = c.tenant_id), 0)
        - coalesce((select sum(cn.grand_total) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.customer_id = c.id and i.tenant_id = c.tenant_id), 0)
        + coalesce((select sum(cn.refund_amount) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.customer_id = c.id and i.tenant_id = c.tenant_id), 0)
      )::text as outstanding
    from customers c
    where c.tenant_id = ${tenantId} and c.status = 'active'
    order by c.name
    limit 500
  `);
  const rows = res.rows as Row[];

  return (
    <div>
      <PageHeader
        eyebrow="Relationships"
        title="Customers"
        description="Named customers carry credit terms, GST identity and a running balance. Walk-in buyers are never stored as customer records; their bills simply say walk-in."
      />
      <div className={`grid gap-5 ${canWrite ? "xl:grid-cols-[330px_minmax(0,1fr)]" : ""}`}>
        {canWrite ? (
          <aside className="card h-fit p-5 xl:sticky xl:top-24">
            <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">New customer</p>
            <CustomerCreateForm slug={tenantSlug} canCredit={canCreditView} />
          </aside>
        ) : null}
        <div>
          {rows.length === 0 ? (
            <EmptyState
              title="No customers yet"
              description="Add a customer to bill on credit, record a GSTIN for B2B invoices, or keep a statement of dues. Walk-in counter sales work without any customer."
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Tax identity</th>
                      {canCreditView ? <th className="text-right">Credit limit / terms</th> : null}
                      <th className="text-right">Outstanding</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const out = D(row.outstanding);
                      return (
                        <tr key={row.id}>
                          <td>
                            <Link href={`${base}/customers/${row.id}`} className="font-semibold text-ink hover:underline">
                              {row.name}
                            </Link>
                            <div className="mt-0.5 text-[0.7rem] text-ink-faint">{row.phone ?? "No phone recorded"}</div>
                          </td>
                          <td className="text-[0.78rem] text-ink-soft">
                            {row.gstin ? (
                              <>
                                <span className="mono">{row.gstin}</span>
                                <span className="mt-0.5 block text-[0.7rem] text-ink-faint">B2B · {row.state_code} {stateName(row.state_code)}</span>
                              </>
                            ) : (
                              <>
                                B2C / unregistered
                                <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{row.state_code ? `${row.state_code} ${stateName(row.state_code)}` : "State not recorded"}</span>
                              </>
                            )}
                          </td>
                          {canCreditView ? (
                            <td className="num text-right text-[0.8rem]">
                              {formatMoney(row.credit_limit, actor.currency)}
                              <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{row.credit_days} day{row.credit_days === 1 ? "" : "s"}</span>
                            </td>
                          ) : null}
                          <td className="num text-right font-medium">
                            {out.lt(0) ? <span className="chip chip-lime">Credit {formatMoney(out.abs(), actor.currency)}</span> : formatMoney(out, actor.currency)}
                          </td>
                          <td className="text-right">
                            <Link href={`${base}/customers/${row.id}`} className="btn btn-ghost btn-sm px-2" aria-label={`Open ${row.name}`}>
                              <Icon name="chevron" className="h-4 w-4" />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="mt-4 text-[0.74rem] leading-relaxed text-ink-faint">
            Outstanding = issued invoices − receipts allocated − credit notes + refunds paid. It includes unpaid wheel-side balances
            and customer credit, and is recomputed from documents every time — never stored as a mutable counter.
          </p>
        </div>
      </div>
    </div>
  );
}

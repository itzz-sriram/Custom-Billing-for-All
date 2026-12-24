import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Chip } from "@/components/ui";
import PaymentsClient, { type Payable } from "@/components/payments/PaymentsClient";
import { D, formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Payments" };

type PayRow = {
  id: string; received_at: string; type: string; method: string; direction: string; amount: string; reference: string | null;
  confirmation_source: string; customer_name: string | null; supplier_name: string | null; recorded_by_name: string | null;
};

export default async function PaymentsPage({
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

  if (!can(actor, "payments.read")) {
    return (
      <div>
        <PageHeader eyebrow="Money" title="Payments" />
        <Notice tone="warn">Your role does not include viewing payments.</Notice>
      </div>
    );
  }

  const canRecord = can(actor, "payments.record") && actor.modules.includes("invoices");
  const canPay = can(actor, "purchases.pay") && actor.modules.includes("purchases");

  const listRes = await db.execute(sql`
    select p.id, p.received_at, p.type, p.method, p.direction, p.amount::text as amount, p.reference, p.confirmation_source,
           c.name as customer_name, s.name as supplier_name, u.name as recorded_by_name
    from payments p
    left join customers c on c.id = p.customer_id
    left join suppliers s on s.id = p.supplier_id
    left join users u on u.id = p.recorded_by
    where p.tenant_id = ${tenantId} and p.branch_id = ${branchId}
    order by p.received_at desc, p.created_at desc
    limit 80
  `);
  const payments = listRes.rows as PayRow[];

  const invoices: Payable[] = [];
  if (canRecord) {
    const invRes = await db.execute(sql`
      select * from (
        select i.id, i.number, i.customer_name, i.currency,
               (i.grand_total
                - coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)
                - coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)
                + coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0))::text as balance
        from invoices i
        where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued'
      ) open_inv
      where balance::numeric > 0.004
      order by balance::numeric desc
      limit 60
    `);
    for (const r of invRes.rows as { id: string; number: string; customer_name: string; balance: string }[]) {
      invoices.push({ id: r.id, balance: r.balance, label: `${r.number} · ${r.customer_name}` });
    }
  }

  const bills: Payable[] = [];
  if (canPay) {
    const billRes = await db.execute(sql`
      select * from (
        select pb.id, pb.number, pb.supplier_invoice_no, s.name as supplier_name,
               (pb.grand_total - coalesce((select sum(ba.amount) from bill_allocations ba where ba.bill_id = pb.id), 0))::text as balance
        from purchase_bills pb join suppliers s on s.id = pb.supplier_id
        where pb.tenant_id = ${tenantId} and pb.branch_id = ${branchId}
      ) open_bills
      where balance::numeric > 0.004
      order by balance::numeric desc
      limit 60
    `);
    for (const r of billRes.rows as { id: string; number: string; supplier_name: string; supplier_invoice_no: string; balance: string }[]) {
      bills.push({ id: r.id, balance: r.balance, label: `${r.number} · ${r.supplier_name} (their inv ${r.supplier_invoice_no})` });
    }
  }

  const initialTab = typeof sp.tab === "string" && sp.tab === "supplier" ? "supplier" : "receipts";
  const fmt = (v: string) => formatMoney(v, actor.currency);
  const typeLabel: Record<string, string> = { customer_receipt: "Customer receipt", supplier_payment: "Supplier payment", refund: "Refund" };

  return (
    <div>
      <PageHeader
        eyebrow={`Money · ${actor.branchName}`}
        title="Payments in and out"
        description="Money movements are separate from revenue, credit notes and stock. Nothing here is gateway-verified in this release: every tender is recorded as manually confirmed, and a screenshot or QR code never settles a bill."
      />

      {invoices.length === 0 && bills.length === 0 ? (
        <Notice tone="info" className="mb-5">
          There is nothing open to collect or pay in this branch right now. New credit invoices, supplier bills and
          partial receipts will appear here automatically.
        </Notice>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section>
          <h2 className="mb-3 font-display text-xl text-ink">Recent money movements</h2>
          <div className="card overflow-hidden">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Type</th>
                    <th>Party</th>
                    <th>Method</th>
                    <th className="text-right">Amount</th>
                    <th>Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-sm text-ink-faint">No payments recorded yet.</td></tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap text-[0.78rem] text-ink-soft">
                          {formatDateTime(p.received_at, actor.timezone)}
                          <span className="mt-0.5 block text-[0.68rem] text-ink-faint">{p.recorded_by_name ?? "System"}</span>
                        </td>
                        <td>
                          <Chip tone={p.type === "supplier_payment" ? "amber" : p.type === "refund" ? "red" : "green"}>{typeLabel[p.type] ?? p.type}</Chip>
                          <span className="mt-1 block text-[0.66rem] text-ink-faint">manual confirmation</span>
                        </td>
                        <td className="text-ink-soft">{p.customer_name ?? p.supplier_name ?? "Walk-in"}</td>
                        <td className="text-ink-soft capitalize">{p.method}</td>
                        <td className={`num text-right font-medium ${p.direction === "out" ? "text-[var(--color-danger)]" : ""}`}>
                          {p.direction === "out" ? "− " : ""}{fmt(p.amount)}
                        </td>
                        <td className="text-[0.76rem] text-ink-soft">{p.reference ?? "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-3 text-[0.74rem] leading-relaxed text-ink-faint">
            Customer receipts and refunds are allocated to documents; supplier payments are allocated to purchase bills.
            Unapplied advances, chargebacks and gateway settlements are not modelled. A gateway integration, when added,
            must confirm through signed callbacks and provider inquiry — never through a browser redirect.
          </p>
        </section>

        <aside className="xl:sticky xl:top-24 xl:self-start">
          <div className="card p-5">
            <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Record a payment</p>
            <PaymentsClient slug={tenantSlug} currency={actor.currency} invoices={invoices} bills={bills} canRecord={canRecord} canPay={canPay} initialTab={initialTab} />
          </div>
        </aside>
      </div>
    </div>
  );
}

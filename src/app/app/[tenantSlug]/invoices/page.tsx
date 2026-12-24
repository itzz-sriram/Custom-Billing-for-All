import Link from "next/link";
import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, EmptyState, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { D, formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoices & notes" };

const PAGE_SIZE = 15;

type Row = {
  id: string; number: string | null; invoice_date: string; customer_name: string; doc_type: string; status: string;
  source: string; currency: string; grand_total: string; taxable_total: string; tax_total: string;
  paid: string; credited: string; refunded: string;
};

export default async function InvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const sp = await searchParams;
  const base = `/app/${tenantSlug}`;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60);
  const rawStatus = typeof sp.status === "string" ? sp.status : "all";
  const status = ["all", "issued", "draft"].includes(rawStatus) ? rawStatus : "all";
  const page = Math.max(1, Math.min(1000, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1));

  const allowed = actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"));
  if (!allowed) {
    return (
      <div>
        <PageHeader eyebrow="Sell" title="Invoices & notes" />
        <Notice tone="warn">
          {actor.modules.includes("invoices")
            ? "Your role does not allow viewing invoices. Ask the owner for invoices.read."
            : "The invoicing module is not enabled for this business."}
        </Notice>
      </div>
    );
  }

  const tenantId = actor.tenantId;
  const branchId = actor.branchId;
  const like = `%${q}%`;
  const countRes = await db.execute(sql`
    select count(*)::int as total from invoices i
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId}
      and (${status} = 'all' or i.status = ${status})
      and (${q} = '' or i.number ilike ${like} or i.customer_name ilike ${like})
  `);
  const total = (countRes.rows as { total: number }[])[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const offset = (safePage - 1) * PAGE_SIZE;

  const rowsRes = await db.execute(sql`
    select i.id, i.number, i.invoice_date::text as invoice_date, i.customer_name, i.doc_type, i.status, i.source, i.currency,
           i.grand_total::text as grand_total, i.taxable_total::text as taxable_total, i.tax_total::text as tax_total,
           coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)::text as paid,
           coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)::text as credited,
           coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0)::text as refunded
    from invoices i
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId}
      and (${status} = 'all' or i.status = ${status})
      and (${q} = '' or i.number ilike ${like} or i.customer_name ilike ${like})
    order by (i.status = 'draft') desc, i.invoice_date desc, i.created_at desc
    limit ${PAGE_SIZE} offset ${offset}
  `);
  const rows = rowsRes.rows as Row[];

  const pageHref = (p: number) => {
    const usp = new URLSearchParams();
    if (q) usp.set("q", q);
    if (status !== "all") usp.set("status", status);
    usp.set("page", String(p));
    return `${base}/invoices?${usp.toString()}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Sell"
        title="Invoices & credit notes"
        description="Issued documents are immutable. Filters apply to your active branch. Payment status is computed from receipts and credit notes, not stored by hand."
        actions={
          <>
            {can(actor, "tenant.export") ? (
              <a href={`/api/v1/exports/invoices?tenant=${tenantSlug}`} className="btn btn-outline btn-sm">
                <Icon name="arrow" className="h-4 w-4 -rotate-90" /> Export CSV
              </a>
            ) : null}
            {can(actor, "sales.draft.create") ? (
              <Link href={`${base}/invoices/new`} className="btn btn-primary btn-sm">
                <Icon name="plus" className="h-4 w-4" /> New invoice draft
              </Link>
            ) : null}
          </>
        }
      />

      <form method="get" className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="inv-q">Search by number or customer</label>
          <input id="inv-q" name="q" defaultValue={q} className="field" placeholder="e.g. INV/2026-27 or Vivek Traders" />
        </div>
        <div>
          <label className="label" htmlFor="inv-status">Status</label>
          <select id="inv-status" name="status" defaultValue={status} className="field">
            <option value="all">All documents</option>
            <option value="issued">Issued only</option>
            <option value="draft">Drafts only</option>
          </select>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary">Filter</button>
          {q || status !== "all" ? <Link href={`${base}/invoices`} className="btn btn-ghost">Clear</Link> : null}
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={q || status !== "all" ? "No documents match these filters" : "No invoices yet"}
          description={
            q || status !== "all"
              ? "Try a different search or clear the filters. Searches are limited to this branch."
              : "Ring up a sale on the counter or prepare a draft invoice for a credit customer. Documents are numbered only when issued."
          }
          action={
            can(actor, "sales.draft.create") ? (
              <Link href={`${base}/invoices/new`} className="btn btn-primary btn-sm">Prepare a draft invoice</Link>
            ) : actor.modules.includes("pos") && can(actor, "sales.finalize") ? (
              <Link href={`${base}/pos`} className="btn btn-primary btn-sm">Open counter</Link>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th className="text-right">Total incl. GST</th>
                  <th className="text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const balance = D(row.grand_total).minus(row.paid).minus(row.credited).plus(row.refunded);
                  const isDraft = row.status === "draft";
                  const partially = D(row.paid).plus(row.credited).gt(0);
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`${base}/invoices/${row.id}`} className="font-semibold text-ink hover:underline">
                          {row.number ?? "Draft invoice"}
                        </Link>
                        <div className="mt-0.5 text-[0.7rem] text-ink-faint">
                          {row.doc_type === "tax_invoice" ? "Tax invoice" : "Bill of supply"} · {row.source === "pos" ? "Counter" : "Manual"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{formatDate(row.invoice_date)}</td>
                      <td className="text-ink-soft">{row.customer_name}</td>
                      <td>
                        {isDraft ? (
                          <Chip tone="amber">Draft</Chip>
                        ) : balance.lte("0.004") ? (
                          <Chip tone="green">Settled</Chip>
                        ) : partially ? (
                          <Chip tone="amber">Part paid</Chip>
                        ) : (
                          <Chip tone="grey">Unpaid</Chip>
                        )}
                      </td>
                      <td className="num text-right">{formatMoney(row.grand_total, row.currency)}</td>
                      <td className="num text-right font-medium">
                        {isDraft ? <span className="text-ink-faint">Not issued</span> : formatMoney(balance, row.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[0.78rem] text-ink-faint">
        <span>
          {total} document{total === 1 ? "" : "s"} · page {safePage} of {pages}
        </span>
        <div className="flex items-center gap-2">
          {safePage > 1 ? <Link href={pageHref(safePage - 1)} className="btn btn-outline btn-sm">Previous</Link> : null}
          {safePage < pages ? <Link href={pageHref(safePage + 1)} className="btn btn-outline btn-sm">Next</Link> : null}
        </div>
      </div>
    </div>
  );
}

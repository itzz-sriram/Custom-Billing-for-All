import Link from "next/link";
import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Stat, EmptyState, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import DashboardCustomizer, { GettingStartedCard, type ChecklistStep, type DashboardWidgetDef } from "@/components/dashboard/DashboardCustomizer";
import { D, formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { TEMPLATES } from "@/lib/features";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard" };

type SalesRow = { taxable: string; exempt: string; tax: string; grand: string; cogs: string; cnt: number };
type CnRow = { taxable: string; tax: string; grand: string; cogs: string; cnt: number };
type PayRow = { receipts: string; refunds: string; supplier: string };
type StockRow = { value: string; low: number; tracked: number };
type TrendRow = { day: string; total: string };
type RecentRow = {
  id: string; number: string | null; invoice_date: string; customer_name: string; grand_total: string;
  doc_type: string; status: string; paid: string; credited: string; refunded: string; currency: string;
};

function greeting(timeZone: string): string {
  try {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(new Date()));
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  } catch {
    return "Hello";
  }
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const welcome = sp.welcome === "1";
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  const from = `${actor.businessDate.slice(0, 8)}01`;
  const to = actor.businessDate;
  const tenantId = actor.tenantId;
  const branchId = actor.branchId;
  const showCost = can(actor, "catalog.cost.read");
  const showStock = actor.modules.includes("inventory") && can(actor, "inventory.read");
  const showAudit = can(actor, "audit.read");
  const showFinance = actor.modules.includes("finance") && can(actor, "finance.read");

  const isCashier = actor.roleCode === "cashier";
  const isAccountant = actor.roleCode === "accountant";

  const [salesRes, todaySalesRes, cnRes, payRes, arRes, apRes, countsRes, shiftRes, heldRes] = await Promise.all([
    db.execute(sql`
      select coalesce(sum(taxable_total),0)::text as taxable, coalesce(sum(exempt_total),0)::text as exempt,
             coalesce(sum(tax_total),0)::text as tax, coalesce(sum(grand_total),0)::text as grand,
             coalesce(sum(cogs_total),0)::text as cogs, count(*)::int as cnt
      from invoices where tenant_id = ${tenantId} and branch_id = ${branchId}
        and status = 'issued' and invoice_date between ${from}::date and ${to}::date
    `),
    db.execute(sql`
      select coalesce(sum(grand_total),0)::text as grand, count(*)::int as cnt
      from invoices where tenant_id = ${tenantId} and branch_id = ${branchId}
        and status = 'issued' and invoice_date = ${to}::date
    `),
    db.execute(sql`
      select coalesce(sum(taxable_total),0)::text as taxable, coalesce(sum(tax_total),0)::text as tax,
             coalesce(sum(grand_total),0)::text as grand, coalesce(sum(cogs_reversed),0)::text as cogs, count(*)::int as cnt
      from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId} and note_date between ${from}::date and ${to}::date
    `),
    db.execute(sql`
      select coalesce(sum(case when type = 'customer_receipt' then amount else 0 end),0)::text as receipts,
             coalesce(sum(case when type = 'refund' then amount else 0 end),0)::text as refunds,
             coalesce(sum(case when type = 'supplier_payment' then amount else 0 end),0)::text as supplier
      from payments
      where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'confirmed'
        and (received_at at time zone ${actor.timezone})::date between ${from}::date and ${to}::date
    `),
    db.execute(sql`
      select (
        coalesce((select sum(grand_total) from invoices where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'issued'), 0)
        - coalesce((select sum(pa.amount) from payment_allocations pa join invoices i on i.id = pa.invoice_id
                    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId}), 0)
        - coalesce((select sum(grand_total) from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId}), 0)
        + coalesce((select sum(refund_amount) from credit_notes where tenant_id = ${tenantId} and branch_id = ${branchId}), 0)
      )::text as ar
    `),
    showFinance || actor.modules.includes("purchases")
      ? db.execute(sql`
          select (
            coalesce((select sum(grand_total) from purchase_bills where tenant_id = ${tenantId} and branch_id = ${branchId}), 0)
            - coalesce((select sum(ba.amount) from bill_allocations ba join purchase_bills pb on pb.id = ba.bill_id
                        where pb.tenant_id = ${tenantId} and pb.branch_id = ${branchId}), 0)
          )::text as ap
        `)
      : Promise.resolve({ rows: [{ ap: "0" }] }),
    db.execute(sql`
      select
        (select count(*)::int from items where tenant_id = ${tenantId} and status = 'active') as items,
        (select count(*)::int from customers where tenant_id = ${tenantId} and status = 'active') as customers,
        (select count(*)::int from invoices where tenant_id = ${tenantId} and status = 'issued') as invoices,
        (select count(*)::int from fiscal_periods where tenant_id = ${tenantId} and status = 'open') as open_periods
    `),
    db.execute(sql`
      select s.id, s.opened_at, s.opening_float::text as opening_float, r.name as register_name, u.name as cashier_name
      from shifts s join registers r on r.id = s.register_id join users u on u.id = s.opened_by
      where s.tenant_id = ${tenantId} and s.branch_id = ${branchId} and s.status = 'open'
      order by s.opened_at limit 1
    `),
    actor.modules.includes("pos")
      ? db.execute(sql`select count(*)::int as cnt from held_carts where tenant_id = ${tenantId} and branch_id = ${branchId} and status = 'held'`)
      : Promise.resolve({ rows: [{ cnt: 0 }] }),
  ]);

  const sales = (salesRes.rows as SalesRow[])[0];
  const todaySales = (todaySalesRes.rows as { grand: string; cnt: number }[])[0];
  const cns = (cnRes.rows as CnRow[])[0];
  const pays = (payRes.rows as PayRow[])[0];
  const ar = D((arRes.rows as { ar: string }[])[0]?.ar ?? "0");
  const ap = D((apRes.rows as { ap: string }[])[0]?.ap ?? "0");
  const counts = (countsRes.rows as { items: number; customers: number; invoices: number; open_periods: number }[])[0];
  const shift = (shiftRes.rows as { id: string; opened_at: string; opening_float: string; register_name: string; cashier_name: string }[])[0];
  const heldCount = (heldRes.rows as { cnt: number }[])[0]?.cnt ?? 0;

  let stock: StockRow | null = null;
  if (showStock) {
    const stockRes = await db.execute(sql`
      select coalesce(sum(b.quantity * b.avg_cost),0)::text as value,
             count(*) filter (where v.reorder_level > 0 and b.quantity <= v.reorder_level)::int as low,
             count(*)::int as tracked
      from stock_balances b
      join variants v on v.id = b.variant_id and v.tenant_id = b.tenant_id
      join items it on it.id = v.item_id
      where b.tenant_id = ${tenantId} and b.branch_id = ${branchId} and v.status = 'active' and it.status = 'active'
    `);
    stock = (stockRes.rows as StockRow[])[0];
  }

  const trendRes = await db.execute(sql`
    select d::date::text as day,
           coalesce((select sum(i.grand_total) from invoices i
                     where i.tenant_id = ${tenantId} and i.branch_id = ${branchId} and i.status = 'issued'
                       and i.invoice_date = d::date), 0)::text as total
    from generate_series((${to}::date - interval '6 days')::date, ${to}::date, interval '1 day') d
    order by d
  `);
  const trend = trendRes.rows as TrendRow[];
  const trendMax = trend.reduce((max, row) => (D(row.total).gt(max) ? D(row.total) : max), D(0));

  const recentRes = await db.execute(sql`
    select i.id, i.number, i.invoice_date::text as invoice_date, i.customer_name, i.grand_total::text as grand_total,
           i.doc_type, i.status, i.currency,
           coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)::text as paid,
           coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)::text as credited,
           coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0)::text as refunded
    from invoices i
    where i.tenant_id = ${tenantId} and i.branch_id = ${branchId}
    order by (i.status = 'draft') desc, i.created_at desc
    limit 7
  `);
  const recent = recentRes.rows as RecentRow[];

  const auditRes = showAudit
    ? await db.execute(sql`
        select id, action, summary, created_at, actor_name from audit_events
        where tenant_id = ${tenantId} and created_at > now() - interval '14 days'
        order by created_at desc limit 6
      `)
    : { rows: [] };
  const audit = auditRes.rows as { id: string; action: string; summary: string; created_at: string; actor_name: string }[];

  const netSales = D(sales.taxable).plus(sales.exempt).minus(cns.taxable);
  const netTax = D(sales.tax).minus(cns.tax);
  const collected = D(pays.receipts).minus(pays.refunds);
  const cogsPosted = D(sales.cogs).minus(cns.cogs);
  const margin = netSales.minus(cogsPosted);
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, actor.currency);
  const firstName = actor.userName.split(" ")[0] || actor.userName;
  const tplName = (TEMPLATES[actor.template as keyof typeof TEMPLATES] ?? TEMPLATES.retail).name;

  const checklistSteps: ChecklistStep[] = [
    {
      id: "item",
      label: actor.template === "services" ? "Add your first service" : "Add your first product",
      hint: `${counts.items} active in catalogue`,
      done: counts.items > 0,
      href: `${base}/catalog/new`,
    },
    {
      id: "customer",
      label: "Add a customer",
      hint: `${counts.customers} saved customer${counts.customers === 1 ? "" : "s"}`,
      done: counts.customers > 0,
      href: `${base}/customers`,
    },
    {
      id: "shift",
      label: "Open a billing shift",
      hint: shift ? `Open on ${shift.register_name}` : "Start your cash drawer",
      done: Boolean(shift),
      href: `${base}/pos`,
    },
    {
      id: "invoice",
      label: "Issue your first invoice",
      hint: `${counts.invoices} issued so far`,
      done: counts.invoices > 0,
      href: actor.modules.includes("pos") ? `${base}/pos` : `${base}/invoices/new`,
    },
  ];

  // Build role-personalized widgets
  const widgets: DashboardWidgetDef[] = [];

  if (isCashier) {
    widgets.push({
      id: "cashier-hero",
      label: "Counter shift summary",
      node: (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            tone="dark"
            label="Today's sales"
            value={fmt(todaySales.grand)}
            hint={`${todaySales.cnt} bill${todaySales.cnt === 1 ? "" : "s"} issued today`}
            icon={<Icon name="receipt" className="h-4 w-4" />}
          />
          <Stat
            label="Shift status"
            value={shift ? "Open" : "Closed"}
            hint={shift ? `${shift.register_name} · float ${fmt(shift.opening_float)}` : "Open a shift to start billing"}
            icon={<Icon name="clock" className="h-4 w-4" />}
          />
          <Stat
            label="Held baskets"
            value={String(heldCount)}
            hint={heldCount > 0 ? "Ready to resume at the counter" : "No paused baskets right now"}
            icon={<Icon name="pause" className="h-4 w-4" />}
          />
          <Stat
            tone="lime"
            label="Collected (month)"
            value={fmt(collected)}
            hint="Cash, UPI, card & bank receipts less refunds"
            icon={<Icon name="wallet" className="h-4 w-4" />}
          />
        </div>
      ),
    });
  } else if (isAccountant) {
    widgets.push({
      id: "accountant-kpis",
      label: "Financial summary",
      node: (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat tone="dark" label="Receivables (AR)" value={fmt(ar)} hint="Unpaid customer invoices" />
          <Stat label="Payables (AP)" value={fmt(ap)} hint="Unpaid supplier bills" />
          <Stat label="GST payable (period)" value={fmt(netTax)} hint="Output GST less credit-note reversals" />
          <Stat
            tone="lime"
            label="Open periods"
            value={String(counts.open_periods)}
            hint="Fiscal periods currently open for posting"
          />
        </div>
      ),
    });
  } else {
    widgets.push({
      id: "owner-kpis",
      label: "Key business metrics",
      node: (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              tone="dark"
              label="Today's sales"
              value={fmt(todaySales.grand)}
              hint={`${todaySales.cnt} bill${todaySales.cnt === 1 ? "" : "s"} today · ${fmt(netSales)} net MTD`}
            />
            <Stat
              label="Total collections (MTD)"
              value={fmt(collected)}
              hint={`Supplier payments ${fmt(pays.supplier)} separate`}
            />
            <Stat
              label="Outstanding payments"
              value={fmt(ar)}
              hint={ar.lt(0) ? "Customers hold credit with you" : "Due from customers after receipts & credit notes"}
            />
            <Stat
              label="GST working total"
              value={fmt(netTax)}
              hint="Output tax less credit notes (not a filed return)"
            />
          </div>
          {(showCost || showStock) ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {showCost ? (
                <Stat
                  tone="lime"
                  label="Contribution (estimate)"
                  value={fmt(margin)}
                  hint="Net sales less posted inventory COGS"
                />
              ) : null}
              {showStock && stock ? (
                <>
                  <Stat label="Stock value at cost" value={fmt(stock.value)} hint={`${stock.tracked} tracked items (avg cost)`} />
                  <Stat
                    label="Low stock alerts"
                    value={String(stock.low)}
                    hint={stock.low > 0 ? "At or below reorder level" : "All items well stocked"}
                  />
                </>
              ) : null}
              {showFinance ? (
                <Stat label="Supplier payables" value={fmt(ap)} hint="Unpaid supplier bills" />
              ) : null}
            </div>
          ) : null}
        </div>
      ),
    });
  }

  widgets.push({
    id: "trend-and-counter",
    label: "Sales trend & counter status",
    node: (
      <div className="grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
        <section className="card p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-ink">Sales, last seven days</h2>
              <p className="mt-1 text-[0.78rem] text-ink-faint">Invoice value including GST at {actor.branchName}.</p>
            </div>
            <span className="chip chip-grey">{formatDate(trend[0]?.day ?? to)} – {formatDate(to)}</span>
          </div>
          <div className="mt-5 flex h-44 items-end gap-2.5 sm:gap-4">
            {trend.map((row) => {
              const value = D(row.total);
              const pct = trendMax.gt(0) ? Math.max(4, value.div(trendMax).times(100).toNumber()) : 3;
              const isToday = row.day === to;
              return (
                <div key={row.day} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2">
                  <span className="num text-[0.68rem] font-medium text-ink-soft">{value.gt(0) ? fmt(value) : "—"}</span>
                  <div
                    className={`w-full rounded-t-lg transition-all ${isToday ? "bg-[var(--primary)]" : "bg-[var(--border-strong)]"}`}
                    style={{ height: `${pct}%`, minHeight: 6 }}
                    title={`${formatDate(row.day)}: ${formatMoney(row.total, actor.currency)}`}
                  />
                  <span className={`text-[0.68rem] ${isToday ? "font-semibold text-ink" : "text-ink-faint"}`}>
                    {formatDate(row.day).slice(0, 6)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card flex flex-col p-5">
          <h2 className="font-display text-xl text-ink">{isAccountant ? "Books quick access" : "Counter right now"}</h2>
          {isAccountant ? (
            <div className="mt-3 space-y-2">
              <Link href={`${base}/finance`} className="btn btn-primary w-full">Open Books &amp; Trial Balance</Link>
              <Link href={`${base}/reports`} className="btn btn-outline w-full">Reports &amp; GST Summary</Link>
              <Link href={`${base}/payments`} className="btn btn-outline w-full">Payments &amp; Dues</Link>
            </div>
          ) : shift ? (
            <>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-faint">Register</dt><dd className="font-medium">{shift.register_name}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-faint">Opened by</dt><dd className="font-medium">{shift.cashier_name}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-faint">Opened at</dt><dd className="font-medium">{formatDateTime(shift.opened_at, actor.timezone)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-faint">Opening float</dt><dd className="num font-medium">{fmt(shift.opening_float)}</dd></div>
              </dl>
              {actor.modules.includes("pos") && (can(actor, "sales.finalize") || can(actor, "sales.quote")) ? (
                <Link href={`${base}/pos`} className="btn btn-primary mt-4 w-full">Start billing</Link>
              ) : null}
            </>
          ) : (
            <>
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                No shift is currently open on this branch. Open a shift with your opening float to start billing.
              </p>
              {actor.modules.includes("pos") && can(actor, "sales.finalize") ? (
                <Link href={`${base}/pos`} className="btn btn-primary mt-4 w-full">Open register shift</Link>
              ) : (
                <Notice tone="info" className="mt-4">A staff member with counter rights needs to open a shift first.</Notice>
              )}
            </>
          )}
        </section>
      </div>
    ),
  });

  widgets.push({
    id: "recent-and-activity",
    label: "Recent invoices & activity",
    node: (
      <div className="grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
            <h2 className="font-display text-xl text-ink">Recent documents</h2>
            <Link href={`${base}/invoices`} className="link text-[0.8rem]">View all</Link>
          </div>
          {recent.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState
                title="No invoices yet"
                description="Start a counter sale or draft an invoice to see your recent activity here."
                action={
                  actor.modules.includes("pos") && can(actor, "sales.finalize") ? (
                    <Link href={`${base}/pos`} className="btn btn-primary btn-sm">Open counter</Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Customer</th>
                    <th className="text-right">Total</th>
                    <th className="text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((row) => {
                    const balance = D(row.grand_total).minus(row.paid).minus(row.credited).plus(row.refunded);
                    return (
                      <tr key={row.id}>
                        <td>
                          <Link href={`${base}/invoices/${row.id}`} className="font-medium text-ink hover:underline">
                            {row.number ?? "Draft invoice"}
                          </Link>
                          <div className="mt-0.5 text-[0.7rem] text-ink-faint">
                            {formatDate(row.invoice_date)} · {row.doc_type === "tax_invoice" ? "Tax invoice" : "Bill of supply"}
                          </div>
                        </td>
                        <td className="text-ink-soft">{row.customer_name}</td>
                        <td className="num text-right">{formatMoney(row.grand_total, row.currency)}</td>
                        <td className="num text-right">
                          {row.status === "draft" ? (
                            <Chip tone="amber">Draft</Chip>
                          ) : balance.lte("0.004") ? (
                            <Chip tone="green">Paid</Chip>
                          ) : (
                            <span className="font-medium">{formatMoney(balance, row.currency)} due</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="font-display text-xl text-ink">Activity</h2>
          {showAudit ? (
            audit.length > 0 ? (
              <ul className="mt-3 space-y-3">
                {audit.map((event) => (
                  <li key={event.id} className="border-b border-[var(--border-subtle)] pb-3 last:border-b-0 last:pb-0">
                    <p className="text-[0.82rem] leading-snug text-ink">{event.summary}</p>
                    <p className="mt-1 text-[0.7rem] text-ink-faint">
                      {event.actor_name} · {formatDateTime(event.created_at, actor.timezone)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-faint">No recorded activity in the last 14 days.</p>
            )
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-ink-faint">
              Your role does not include the audit trail. Contact an owner or accountant if you need access.
            </p>
          )}
          {stock && stock.low > 0 ? (
            <Notice tone="warn" className="mt-4">
              {stock.low} item{stock.low === 1 ? "" : "s"} running low. <Link href={`${base}/inventory`} className="link">Review stock</Link>
            </Notice>
          ) : null}
        </div>
      </div>
    ),
  });

  return (
    <div>
      <PageHeader
        eyebrow={`${actor.branchName} · ${tplName} · ${formatDate(actor.businessDate)}`}
        title={`${greeting(actor.timezone)}, ${firstName}.`}
        description={
          isCashier
            ? "Focus on fast counter billing, active shifts, and held baskets."
            : isAccountant
              ? "Review receivables, payables, GST summaries, and open accounting periods."
              : `Here is how ${actor.tenantName} is doing today and month to date.`
        }
        actions={
          <>
            {actor.modules.includes("pos") && can(actor, "sales.finalize") ? (
              <Link href={`${base}/pos`} className="btn btn-primary btn-sm">
                <Icon name="store" className="h-4 w-4" /> Start billing
              </Link>
            ) : null}
            {actor.modules.includes("invoices") && can(actor, "sales.draft.create") ? (
              <Link href={`${base}/invoices/new`} className="btn btn-outline btn-sm">
                <Icon name="plus" className="h-4 w-4" /> New invoice
              </Link>
            ) : null}
          </>
        }
      />

      {!isCashier ? (
        <GettingStartedCard steps={checklistSteps} storageKey={actor.tenantSlug} welcome={welcome} />
      ) : null}

      <DashboardCustomizer storageKey={`${actor.tenantSlug}_${actor.roleCode}`} widgets={widgets} />
    </div>
  );
}

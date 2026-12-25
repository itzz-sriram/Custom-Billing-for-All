import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Stat, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import PeriodControls from "@/components/finance/PeriodControls";
import FinanceViewToggle from "@/components/finance/FinanceViewToggle";
import { D, formatMoney } from "@/lib/money";
import { fiscalYearFor, formatDate, formatDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accounting" };

type AccountBalance = { code: string; name: string; type: string; system_code: string | null; debit: string; credit: string };

async function accountBalances(tenantId: string, from: string | null, to: string) {
  const res = await db.execute(sql`
    select a.code, a.name, a.type, a.system_code, a.normal_side,
           coalesce(sum(l.debit), 0)::text as debit, coalesce(sum(l.credit), 0)::text as credit
    from accounts a
    left join journal_lines l on l.account_id = a.id and l.tenant_id = a.tenant_id
      and l.journal_id in (
        select j.id from journals j
        where j.tenant_id = ${tenantId} and j.entry_date <= ${to}::date ${from ? sql`and j.entry_date >= ${from}::date` : sql``}
      )
    where a.tenant_id = ${tenantId}
    group by a.id, a.code, a.name, a.type, a.system_code, a.normal_side
    order by a.code
  `);
  return res.rows as (AccountBalance & { normal_side: string })[];
}

export default async function FinancePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  const tenantId = actor.tenantId;

  if (!actor.modules.includes("finance") || !can(actor, "finance.read")) {
    return (
      <div>
        <PageHeader eyebrow="Money" title="Accounting" />
        <Notice tone="warn">
          {!actor.modules.includes("finance")
            ? "The accounting module is not enabled for this business. Journals are still posted; enable it in Settings → Modules to view the books."
            : "Your role does not include viewing accounting books."}
        </Notice>
      </div>
    );
  }

  const asOf = actor.businessDate;
  const fy = fiscalYearFor(asOf, actor.fiscalYearStartMonth);
  const showJournals = can(actor, "finance.journal.read");
  const canClose = can(actor, "finance.period.close");
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, actor.currency);

  const [ytd, trial, payRes, arRes, apRes, periodRes] = await Promise.all([
    accountBalances(tenantId, fy.start, asOf),
    accountBalances(tenantId, null, asOf),
    db.execute(sql`
      select coalesce(sum(case when type = 'customer_receipt' then amount else 0 end),0)::text as receipts,
             coalesce(sum(case when type = 'refund' then amount else 0 end),0)::text as refunds
      from payments
      where tenant_id = ${tenantId} and status = 'confirmed'
        and (received_at at time zone ${actor.timezone})::date between ${fy.start}::date and ${asOf}::date
    `),
    db.execute(sql`
      select (
        coalesce((select sum(grand_total) from invoices where tenant_id = ${tenantId} and status = 'issued'), 0)
        - coalesce((select sum(pa.amount) from payment_allocations pa join invoices i on i.id = pa.invoice_id where i.tenant_id = ${tenantId}), 0)
        - coalesce((select sum(grand_total) from credit_notes where tenant_id = ${tenantId}), 0)
        + coalesce((select sum(refund_amount) from credit_notes where tenant_id = ${tenantId}), 0)
      )::text as ar
    `),
    db.execute(sql`
      select (
        coalesce((select sum(grand_total) from purchase_bills where tenant_id = ${tenantId}), 0)
        - coalesce((select sum(ba.amount) from bill_allocations ba join purchase_bills pb on pb.id = ba.bill_id where pb.tenant_id = ${tenantId}), 0)
      )::text as ap
    `),
    db.execute(sql`
      select id, name, starts_on::text as starts_on, ends_on::text as ends_on, status, closed_at
      from fiscal_periods where tenant_id = ${tenantId} and ends_on >= ${fy.start}::date
      order by starts_on limit 18
    `),
  ]);

  const payRow = (payRes.rows as { receipts: string; refunds: string }[])[0];
  const collections = D(payRow?.receipts ?? "0").minus(payRow?.refunds ?? "0");
  const arTotal = D((arRes.rows as { ar: string }[])[0]?.ar ?? "0");
  const apTotal = D((apRes.rows as { ap: string }[])[0]?.ap ?? "0");

  const net = (a: AccountBalance, side: "credit" | "debit") => (side === "credit" ? D(a.credit).minus(a.debit) : D(a.debit).minus(a.credit));
  let revenue = D(0);
  let cogs = D(0);
  let otherExpenses = D(0);
  for (const a of ytd) {
    if (a.type === "revenue") revenue = revenue.plus(net(a, "credit"));
    else if (a.type === "expense" && a.system_code === "cogs") cogs = cogs.plus(net(a, "debit"));
    else if (a.type === "expense") otherExpenses = otherExpenses.plus(net(a, "debit"));
  }
  const grossProfit = revenue.minus(cogs);
  const netProfit = grossProfit.minus(otherExpenses);

  const trialRows = trial.filter((a) => D(a.debit).plus(D(a.credit)).gt(0));
  const totalDebit = trialRows.reduce((acc, a) => acc.plus(a.debit), D(0));
  const totalCredit = trialRows.reduce((acc, a) => acc.plus(a.credit), D(0));
  const periods = periodRes.rows as { id: string; name: string; starts_on: string; ends_on: string; status: string; closed_at: string | null }[];

  const journalRes = showJournals
    ? await db.execute(sql`
        select j.id, j.entry_date::text as entry_date, j.source_type, j.effect_key, j.memo, j.created_at,
               a.code, a.name as account_name, l.debit::text as debit, l.credit::text as credit, l.description, l.id as line_id
        from journals j
        join journal_lines l on l.journal_id = j.id
        join accounts a on a.id = l.account_id
        where j.tenant_id = ${tenantId} and j.entry_date between ${fy.start}::date and ${asOf}::date
        order by j.created_at desc, j.id desc, l.id
        limit 90
      `)
    : { rows: [] };
  const journalRows = journalRes.rows as { id: string; entry_date: string; source_type: string; effect_key: string; memo: string | null; created_at: Date | string; code: string; account_name: string; debit: string; credit: string; description: string | null; line_id: string }[];
  const journalMap = new Map<string, { id: string; entry_date: string; source_type: string; effect_key: string; memo: string | null; created_at: Date | string; lines: { code: string; account_name: string; debit: string; credit: string; description: string | null; line_id: string }[] }>();
  for (const row of journalRows) {
    const existing = journalMap.get(row.id);
    const line = { code: row.code, account_name: row.account_name, debit: row.debit, credit: row.credit, description: row.description, line_id: row.line_id };
    if (existing) existing.lines.push(line);
    else journalMap.set(row.id, { id: row.id, entry_date: row.entry_date, source_type: row.source_type, effect_key: row.effect_key, memo: row.memo, created_at: row.created_at, lines: [line] });
  }
  const journals = Array.from(journalMap.values()).slice(0, 7);
  const pnlAccounts = ytd.filter((a) => (a.type === "revenue" || a.type === "expense") && (D(a.debit).gt(0) || D(a.credit).gt(0)));

  const defaultMode = actor.roleCode === "accountant" || actor.roleCode === "auditor" ? "advanced" : "simple";

  const simpleView = (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat tone="dark" label="Sales income (FY)" value={fmt(revenue)} hint="Net of returns, excluding GST" />
        <Stat label="Money collected (FY)" value={fmt(collections)} hint="Customer receipts minus refunds" />
        <Stat label="Customer dues" value={fmt(arTotal)} hint="Total unpaid across issued invoices" />
        <Stat label="Supplier dues" value={fmt(apTotal)} hint="Total unpaid across purchase bills" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">Profit &amp; loss snapshot</h2>
          <p className="mt-1 text-xs text-ink-faint">Fiscal year {fy.label}, up to {formatDate(asOf)}.</p>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-ink-soft">Sales income (excl. GST)</dt>
              <dd className="num font-semibold text-ink">{fmt(revenue)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-ink-soft">Cost of goods sold (inventory)</dt>
              <dd className="num text-ink">− {fmt(cogs)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
              <dt className="font-medium text-ink">Gross profit</dt>
              <dd className="num font-semibold text-ink">{fmt(grossProfit)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-ink-soft">Other recorded expenses</dt>
              <dd className="num text-ink">− {fmt(otherExpenses)}</dd>
            </div>
            <div className="flex justify-between gap-3 pt-1">
              <dt className="font-display text-lg text-ink">Net profit (estimate)</dt>
              <dd className="num font-display text-xl font-semibold text-ink">{fmt(netProfit)}</dd>
            </div>
          </dl>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">What this means</h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-ink-soft">
            <li>• Every figure above comes directly from real posted invoices, payments, credit notes, and purchase bills.</li>
            <li>• GST collected is tracked separately and is not counted as your revenue.</li>
            <li>• General operating expenses (rent, salaries, utilities) are not yet entered in this release, so net profit is a management estimate.</li>
          </ul>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href={`${base}/reports`} className="btn btn-primary btn-sm">Open detailed reports</Link>
            <Link href={`${base}/payments`} className="btn btn-outline btn-sm">Manage payments</Link>
          </div>
        </section>
      </div>
    </div>
  );

  const advancedView = (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat tone="dark" label="Revenue (net of returns)" value={fmt(revenue)} hint="Excludes GST" />
        <Stat label="Cost of goods sold" value={fmt(cogs)} hint="Stock-tracked COGS" />
        <Stat label="Gross profit" value={fmt(grossProfit)} hint="Revenue less COGS" />
        <Stat label="Other expenses" value={fmt(otherExpenses)} hint="Write-offs & adjustments" />
        <Stat tone="lime" label="Net profit (mgmt)" value={fmt(netProfit)} hint="Before year-end adjustments" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-5">
            <div>
              <h2 className="font-display text-xl text-ink">Trial balance</h2>
              <p className="mt-0.5 text-[0.76rem] text-ink-faint">All posted journals up to {formatDate(asOf)}.</p>
            </div>
            <Chip tone={totalDebit.minus(totalCredit).abs().lt("0.005") ? "green" : "red"}>
              {totalDebit.minus(totalCredit).abs().lt("0.005") ? "Balanced" : "Out of balance"}
            </Chip>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Account</th><th>Type</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr>
              </thead>
              <tbody>
                {trialRows.map((a) => (
                  <tr key={a.code}>
                    <td><span className="mono text-[0.72rem] text-ink-faint">{a.code}</span> <span className="font-medium text-ink">{a.name}</span></td>
                    <td className="text-[0.76rem] text-ink-soft capitalize">{a.type}</td>
                    <td className="num text-right">{D(a.debit).gt(0) ? fmt(a.debit) : "—"}</td>
                    <td className="num text-right">{D(a.credit).gt(0) ? fmt(a.credit) : "—"}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td colSpan={2}>Total</td>
                  <td className="num text-right">{fmt(totalDebit)}</td>
                  <td className="num text-right">{fmt(totalCredit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="border-t border-[var(--border)] px-5 py-3">
            <h3 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">P&amp;L accounts ({formatDate(fy.start)} – {formatDate(asOf)})</h3>
            <ul className="mt-2 space-y-1.5 text-[0.82rem]">
              {pnlAccounts.map((a) => {
                const amount = a.type === "revenue" || a.normal_side === "credit" ? D(a.credit).minus(a.debit) : D(a.debit).minus(a.credit);
                return (
                  <li key={a.code} className="flex justify-between gap-3 border-b border-[var(--border-subtle)] pb-1.5 last:border-b-0 last:pb-0">
                    <span className="text-ink-soft"><span className="mono mr-1.5 text-[0.7rem] text-ink-faint">{a.code}</span>{a.name}</span>
                    <span className="num font-medium">{fmt(amount)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <h2 className="font-display text-xl text-ink">Fiscal periods</h2>
              <p className="mt-0.5 text-[0.76rem] text-ink-faint">Closing a period prevents new postings dated in it.</p>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Period</th><th>Range</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {periods.map((p) => (
                    <tr key={p.id}>
                      <td className="font-medium text-ink">{p.name}</td>
                      <td className="whitespace-nowrap text-[0.76rem] text-ink-soft">{formatDate(p.starts_on)} – {formatDate(p.ends_on)}</td>
                      <td>{p.status === "closed" ? <Chip tone="grey">Closed</Chip> : <Chip tone="green">Open</Chip>}</td>
                      <td className="text-right">
                        <PeriodControls slug={tenantSlug} periodId={p.id} periodName={p.name} status={p.status} canClose={canClose} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {showJournals ? (
            <section className="card p-5">
              <h2 className="font-display text-xl text-ink">Latest journals</h2>
              <div className="mt-3 space-y-3">
                {journals.length === 0 ? (
                  <p className="text-sm text-ink-faint">No journals posted yet in this fiscal year.</p>
                ) : (
                  journals.map((j) => (
                    <details key={j.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5">
                      <summary className="cursor-pointer list-none">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-[0.82rem] font-semibold text-ink">{j.memo ?? j.source_type}</span>
                            <span className="mt-0.5 block text-[0.7rem] text-ink-faint">
                              {formatDate(j.entry_date)} · {j.source_type} · {formatDateTime(j.created_at, actor.timezone)}
                            </span>
                          </div>
                          <span className="mono text-[0.68rem] text-ink-faint">{j.effect_key.split(":")[0]}</span>
                        </div>
                      </summary>
                      <table className="mt-2 w-full text-[0.78rem]">
                        <tbody>
                          {j.lines.map((l) => (
                            <tr key={l.line_id} className="border-t border-[var(--border-subtle)]">
                              <td className="py-1.5 pr-2 text-ink-soft"><span className="mono mr-1.5 text-[0.68rem] text-ink-faint">{l.code}</span>{l.account_name}</td>
                              <td className="num py-1.5 text-right">{D(l.debit).gt(0) ? fmt(l.debit) : "—"}</td>
                              <td className="num py-1.5 pl-3 text-right">{D(l.credit).gt(0) ? fmt(l.credit) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  ))
                )}
              </div>
            </section>
          ) : (
            <Notice tone="info">Your role can view statements but not individual journal entries.</Notice>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        eyebrow={`Accounting · fiscal year ${fy.label} · up to ${formatDate(asOf)}`}
        title="Accounting & books"
        description="Switch between the plain-language business overview and full double-entry accounting."
        actions={
          <Link href={`${base}/reports`} className="btn btn-outline btn-sm">
            <Icon name="chart" className="h-4 w-4" /> Reports
          </Link>
        }
      />

      <Notice tone="info" className="mb-5">
        <strong>Management accounts.</strong> Computed from real posted records; not audited or filed statements.
      </Notice>

      <FinanceViewToggle
        defaultMode={defaultMode}
        canViewAdvanced={can(actor, "finance.read")}
        simpleView={simpleView}
        advancedView={advancedView}
      />
    </div>
  );
}

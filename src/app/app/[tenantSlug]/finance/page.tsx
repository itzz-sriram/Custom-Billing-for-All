import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Stat, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import PeriodControls from "@/components/finance/PeriodControls";
import FinanceViewSwitch from "@/components/finance/FinanceViewSwitch";
import { D, formatMoney } from "@/lib/money";
import { fiscalYearFor, formatDate, formatDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Books & periods" };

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
        <PageHeader eyebrow="Money" title="Books & periods" />
        <Notice tone="warn">
          {!actor.modules.includes("finance")
            ? "The finance module is not enabled for this business. Journals are still posted; enable it in Settings → Modules to view the books."
            : "Your role does not include viewing the books."}
        </Notice>
      </div>
    );
  }

  const asOf = actor.businessDate;
  const fy = fiscalYearFor(asOf, actor.fiscalYearStartMonth);
  const showJournals = can(actor, "finance.journal.read");
  const canClose = can(actor, "finance.period.close");
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, actor.currency);

  const ytd = await accountBalances(tenantId, fy.start, asOf);
  const trial = await accountBalances(tenantId, null, asOf);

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

  const periodRes = await db.execute(sql`
    select id, name, starts_on::text as starts_on, ends_on::text as ends_on, status, closed_at
    from fiscal_periods where tenant_id = ${tenantId} and ends_on >= ${fy.start}::date
    order by starts_on limit 18
  `);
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

  return (
    <div>
      <PageHeader
        eyebrow={`Books · fiscal year ${fy.label} · up to ${formatDate(asOf)}`}
        title="Books & periods"
        description="A real double-entry ledger posted by the billing engine: every sale, receipt, refund, goods receipt, bill and adjustment writes a balanced journal in the same transaction."
        actions={
          <>
            <Link href={`${base}/reports`} className="btn btn-outline btn-sm"><Icon name="chart" className="h-4 w-4" /> Reports</Link>
          </>
        }
      />

      <Notice tone="info" className="mb-5">
        <strong>Management accounts.</strong> Computed from posted journals up to {formatDate(asOf)}; not audited, not filed, and
        not a balance sheet (no year-end closing entries, depreciation, accruals or tax provisioning). Trial balance and P&amp;L
        are labelled estimates until your accountant reviews them.
      </Notice>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat tone="dark" label="Revenue (net of returns)" value={fmt(revenue)} hint="Sales, rounding and sales returns accounts — excluding GST." />
        <Stat label="Cost of goods sold" value={fmt(cogs)} hint="Inventory cost of stock-tracked lines sold, net of restocked returns. Service delivery cost is not posted." />
        <Stat label="Gross profit" value={fmt(grossProfit)} hint="Revenue less posted inventory COGS." />
        <Stat label="Other expenses" value={fmt(otherExpenses)} hint="Stock write-offs and adjustments; general expense postings are not available in this release." />
        <Stat tone="lime" label="Net profit (management)" value={fmt(netProfit)} hint="Before any year-end adjustments or taxes on profit." />
      </div>

      <FinanceViewSwitch
        defaultView={actor.roleCode === "accountant" ? "advanced" : "simple"}
        simpleContent={
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="font-display text-xl text-ink">Profit &amp; loss breakdown</h2>
              <p className="mt-1 text-[0.78rem] text-ink-faint">
                Plain-language summary for {formatDate(fy.start)} – {formatDate(asOf)}.
              </p>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex justify-between gap-3 border-b border-[var(--ub-line-subtle)] pb-2">
                  <dt className="text-ink-soft">Sales income (net of returns &amp; GST)</dt>
                  <dd className="num font-semibold text-ink">{fmt(revenue)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b border-[var(--ub-line-subtle)] pb-2">
                  <dt className="text-ink-soft">Cost of stock sold</dt>
                  <dd className="num font-medium text-ink">− {fmt(cogs)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b border-[var(--ub-line-subtle)] pb-2">
                  <dt className="font-semibold text-ink">Gross profit</dt>
                  <dd className="num font-semibold text-ink">{fmt(grossProfit)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b border-[var(--ub-line-subtle)] pb-2">
                  <dt className="text-ink-soft">Stock adjustments &amp; write-offs</dt>
                  <dd className="num font-medium text-ink">− {fmt(otherExpenses)}</dd>
                </div>
                <div className="flex justify-between gap-3 pt-1">
                  <dt className="font-semibold text-ink">Estimated net profit</dt>
                  <dd className="num text-base font-bold text-[var(--ub-accent)]">{fmt(netProfit)}</dd>
                </div>
              </dl>
            </section>
            <section className="card p-5">
              <h2 className="font-display text-xl text-ink">Ledger health</h2>
              <p className="mt-1 text-[0.78rem] text-ink-faint">
                Every invoice, receipt, refund and bill automatically writes a balanced entry behind the scenes.
              </p>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-3.5">
                  <span className="text-sm font-medium text-ink">Books status</span>
                  <Chip tone={totalDebit.minus(totalCredit).abs().lt("0.005") ? "green" : "red"}>
                    {totalDebit.minus(totalCredit).abs().lt("0.005") ? "Balanced" : "Needs review"}
                  </Chip>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-3.5">
                  <span className="text-sm font-medium text-ink">Open accounting periods</span>
                  <span className="chip chip-grey">{periods.filter((p) => p.status !== "closed").length} open</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-3.5">
                  <span className="text-sm font-medium text-ink">Total debits = credits</span>
                  <span className="num text-sm font-semibold text-ink">{fmt(totalDebit)}</span>
                </div>
              </div>
              <p className="hint mt-4">Switch to <strong>Advanced accounting</strong> above to inspect the trial balance, close periods, or drill into journal entries.</p>
            </section>
          </div>
        }
        advancedContent={
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-5">
            <div>
              <h2 className="font-display text-xl text-ink">Trial balance</h2>
              <p className="mt-0.5 text-[0.76rem] text-ink-faint">All posted journals up to {formatDate(asOf)}. Every account is a real ledger account; the difference must be zero.</p>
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
                    <td className="text-[0.76rem] text-ink-soft capitalize">{a.type}{a.type === "revenue" && a.normal_side === "debit" ? " (contra)" : ""}</td>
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
          <div className="border-t border-[var(--color-line)] px-5 py-3">
            <h3 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Profit &amp; loss accounts, {formatDate(fy.start)} – {formatDate(asOf)}</h3>
            <ul className="mt-2 space-y-1.5 text-[0.82rem]">
              {pnlAccounts.map((a) => {
                const amount = a.type === "revenue" || a.normal_side === "credit" ? D(a.credit).minus(a.debit) : D(a.debit).minus(a.credit);
                return (
                  <li key={a.code} className="flex justify-between gap-3 border-b border-[#efebe2] pb-1.5 last:border-b-0 last:pb-0">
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
              <p className="mt-0.5 text-[0.76rem] text-ink-faint">Closing a period blocks new postings dated in it — on every write path, including counter sales and back-dated supplier bills.</p>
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
            {!canClose ? (
              <p className="border-t border-[var(--color-line)] px-5 py-3 text-[0.74rem] text-ink-faint">
                Closing or reopening a period needs finance.period.close (owner, accountant). Every close and reopen is audited.
              </p>
            ) : (
              <p className="border-t border-[var(--color-line)] px-5 py-3 text-[0.74rem] text-ink-faint">
                Reopening is deliberately possible for the accountant but is always recorded in the audit trail with who did it and when. No period is silently reopened.
              </p>
            )}
          </section>

          {showJournals ? (
            <section className="card p-5">
              <h2 className="font-display text-xl text-ink">Latest journals</h2>
              <p className="mt-0.5 text-[0.76rem] text-ink-faint">Posted documents cannot be edited or deleted; the database rejects it. Each journal is unique per source effect, so replays never double-post.</p>
              <div className="mt-3 space-y-3">
                {journals.length === 0 ? (
                  <p className="text-sm text-ink-faint">No journals have been posted in this fiscal year yet.</p>
                ) : (
                  journals.map((j) => (
                    <details key={j.id} className="rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] px-3 py-2.5">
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
                            <tr key={l.line_id} className="border-t border-[#efebe2]">
                              <td className="py-1.5 pr-2 text-ink-soft"><span className="mono mr-1.5 text-[0.68rem] text-ink-faint">{l.code}</span>{l.account_name}</td>
                              <td className="num py-1.5 text-right">{D(l.debit).gt(0) ? fmt(l.debit) : "—"}</td>
                              <td className="num py-1.5 pl-3 text-right">{D(l.credit).gt(0) ? fmt(l.credit) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {j.lines[0]?.description ? <p className="mt-1 text-[0.7rem] text-ink-faint">{j.lines[0].description}</p> : null}
                    </details>
                  ))
                )}
              </div>
            </section>
          ) : (
            <Notice tone="info">
              Your role can see the statements but not individual journals. finance.journal.read is needed to drill into posted journals.
            </Notice>
          )}
        </div>
      </div>
        }
      />
    </div>
  );
}

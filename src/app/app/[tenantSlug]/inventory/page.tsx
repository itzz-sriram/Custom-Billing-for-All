import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Stat, Notice, EmptyState, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import AdjustmentForm from "@/components/inventory/AdjustmentForm";
import { D, formatMoney, formatQty } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inventory" };

const MOVEMENT_LABELS: Record<string, string> = {
  opening: "Opening stock", adjustment_in: "Adjustment in", adjustment_out: "Adjustment out",
  purchase_receipt: "Goods received", sale: "Sale", sale_return: "Sales return restocked",
};

export default async function InventoryPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  const tenantId = actor.tenantId;
  const branchId = actor.branchId;

  if (!actor.modules.includes("inventory") || !can(actor, "inventory.read")) {
    return (
      <div>
        <PageHeader eyebrow="Stock" title="Inventory" />
        <Notice tone="warn">
          {!actor.modules.includes("inventory")
            ? "The stock ledger is not enabled for this business. An owner or manager can enable it in Settings → Modules."
            : "Your role does not include viewing stock."}
        </Notice>
      </div>
    );
  }

  const showCost = can(actor, "catalog.cost.read");
  const balCostCols = showCost
    ? sql`b.avg_cost::text as avg_cost, (b.quantity * b.avg_cost)::text as value,`
    : sql`null::text as avg_cost, null::text as value,`;
  const movCostCols = showCost
    ? sql`m.unit_cost::text as movement_unit_cost, m.value::text as movement_value,`
    : sql`null::text as movement_unit_cost, null::text as movement_value,`;

  const balRes = await db.execute(sql`
    select b.variant_id, i.name as item_name, v.sku, i.unit_code, b.quantity::text as on_hand, b.reserved::text as reserved,
           (b.quantity - b.reserved)::text as available, v.reorder_level::text as reorder_level, ${balCostCols}
           i.status as item_status, v.status as variant_status
    from stock_balances b
    join variants v on v.id = b.variant_id and v.tenant_id = b.tenant_id
    join items i on i.id = v.item_id and i.tenant_id = b.tenant_id
    where b.tenant_id = ${tenantId} and b.branch_id = ${branchId}
    order by i.name, v.name
  `);
  const balances = balRes.rows as {
    variant_id: string; item_name: string; sku: string; unit_code: string; on_hand: string; reserved: string;
    available: string; reorder_level: string; avg_cost: string | null; value: string | null; item_status: string; variant_status: string;
  }[];

  const movRes = await db.execute(sql`
    select m.created_at, m.movement_type, m.quantity::text as quantity, m.reference, ${movCostCols}
           i.name as item_name, v.sku, i.unit_code, u.name as created_by_name
    from stock_movements m
    join variants v on v.id = m.variant_id
    join items i on i.id = v.item_id
    left join users u on u.id = m.created_by
    where m.tenant_id = ${tenantId} and m.branch_id = ${branchId}
    order by m.created_at desc, m.effect_key desc
    limit 60
  `);
  const movements = movRes.rows as {
    created_at: Date | string; movement_type: string; quantity: string; reference: string | null;
    movement_unit_cost: string | null; movement_value: string | null; item_name: string; sku: string; unit_code: string;
    created_by_name: string | null;
  }[];

  const optionRes = await db.execute(sql`
    select v.id, i.name as item_name, v.name as variant_name, v.sku, i.unit_code
    from variants v join items i on i.id = v.item_id
    where v.tenant_id = ${tenantId} and v.status = 'active' and i.status = 'active' and i.type = 'product' and i.track_stock = true
    order by i.name, v.name limit 500
  `);
  const options = (optionRes.rows as { id: string; item_name: string; variant_name: string; sku: string; unit_code: string }[]).map((r) => ({
    id: r.id, label: r.item_name, unit: r.unit_code, sku: r.sku,
  }));

  const activeBalances = balances.filter((b) => b.variant_status === "active" && b.item_status === "active");
  const totalValue = activeBalances.reduce((acc, b) => acc.plus(b.value ?? "0"), D(0));
  const low = activeBalances.filter((b) => D(b.reorder_level).gt(0) && D(b.on_hand).lte(b.reorder_level));
  const totalOnHandCost = showCost ? totalValue : null;

  return (
    <div>
      <PageHeader
        eyebrow={`Stock · ${actor.branchName}`}
        title="Inventory ledger"
        description="Sellable stock = on-hand minus reserved. Every receipt, sale, return and write-off is an immutable movement; the balance is a projection of that ledger and is tested against it."
        actions={
          actor.modules.includes("purchases") && can(actor, "purchases.read") ? (
            <Link href={`${base}/purchases`} className="btn btn-outline btn-sm">
              <Icon name="truck" className="h-4 w-4" /> Receive stock / supplier bills
            </Link>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Tracked lines in this branch" value={String(activeBalances.length)} hint="Active stock-tracked products with a balance row." />
        <Stat tone="lime" label="Stock value at cost" value={totalOnHandCost !== null ? formatMoney(totalOnHandCost, actor.currency) : "Hidden"} hint={showCost ? "Weighted-average cost. This is the inventory asset in the books (subject to open-period postings)." : "Requires catalog.cost.read."} />
        <Stat label="Low stock" value={String(low.length)} hint="On hand at or below reorder level. Replenish through a goods receipt." />
        <Stat label="Movements shown" value={String(movements.length)} hint="Latest 60 movements in this branch, newest first." />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 font-display text-xl text-ink">Stock on hand</h2>
            {activeBalances.length === 0 ? (
              <EmptyState
                title="No stock yet"
                description="Add opening stock when you create an item, receive goods from a supplier (Purchases), or post an adjustment in."
              />
            ) : (
              <div className="card overflow-hidden">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th className="text-right">On hand</th>
                        <th className="text-right">Reserved</th>
                        <th className="text-right">Sellable</th>
                        {showCost ? <th className="text-right">Avg cost</th> : null}
                        {showCost ? <th className="text-right">Value</th> : null}
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeBalances.map((b) => {
                        const isLow = D(b.reorder_level).gt(0) && D(b.on_hand).lte(b.reorder_level);
                        return (
                          <tr key={b.variant_id}>
                            <td>
                              <span className="font-medium text-ink">{b.item_name}</span>
                              <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{b.sku} · {b.unit_code}</span>
                            </td>
                            <td className="num text-right">{formatQty(b.on_hand)}</td>
                            <td className="num text-right text-ink-faint">{formatQty(b.reserved)}</td>
                            <td className="num text-right font-medium">{formatQty(b.available)}</td>
                            {showCost ? <td className="num text-right">{formatMoney(b.avg_cost ?? "0", actor.currency)}</td> : null}
                            {showCost ? <td className="num text-right">{formatMoney(b.value ?? "0", actor.currency)}</td> : null}
                            <td>{isLow ? <Chip tone="amber">Low stock</Chip> : <Chip tone="green">In stock</Chip>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {balances.length > activeBalances.length ? (
              <p className="mt-2 text-[0.72rem] text-ink-faint">
                {balances.length - activeBalances.length} archived item line{balances.length - activeBalances.length === 1 ? " is" : "s are"} hidden here; their stock and history are retained.
              </p>
            ) : null}
          </section>

          <section>
            <h2 className="mb-3 font-display text-xl text-ink">Movement ledger</h2>
            <div className="card overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Item</th>
                      <th>Movement</th>
                      <th className="text-right">Qty</th>
                      {showCost ? <th className="text-right">Cost</th> : null}
                      {showCost ? <th className="text-right">Value</th> : null}
                      <th>Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.length === 0 ? (
                      <tr><td colSpan={showCost ? 7 : 5} className="py-8 text-center text-sm text-ink-faint">No movements yet.</td></tr>
                    ) : (
                      movements.map((m, index) => (
                        <tr key={`${m.created_at}-${index}`}>
                          <td className="whitespace-nowrap text-[0.76rem] text-ink-soft">
                            {formatDateTime(m.created_at, actor.timezone)}
                            <span className="mt-0.5 block text-[0.68rem] text-ink-faint">{m.created_by_name ?? "System"}</span>
                          </td>
                          <td>
                            <span className="text-[0.82rem] font-medium text-ink">{m.item_name}</span>
                            <span className="mt-0.5 block text-[0.68rem] text-ink-faint">{m.sku}</span>
                          </td>
                          <td className="text-[0.78rem] text-ink-soft">
                            {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                            <span className="mt-0.5 block text-[0.68rem] text-ink-faint">{m.sku && m.reference ? m.reference : ""}</span>
                          </td>
                          <td className={`num text-right font-medium ${D(m.quantity).lt(0) ? "text-[var(--color-danger)]" : "text-[#1c6b47]"}`}>
                            {D(m.quantity).gt(0) ? "+" : ""}{formatQty(m.quantity)} {m.unit_code}
                          </td>
                          {showCost ? <td className="num text-right">{m.movement_unit_cost ? formatMoney(m.movement_unit_cost, actor.currency) : "—"}</td> : null}
                          {showCost ? <td className="num text-right">{m.movement_value ? formatMoney(m.movement_value, actor.currency) : "—"}</td> : null}
                          <td className="text-[0.74rem] text-ink-soft">{m.reference ?? "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <div className="card p-5">
            <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Stock adjustment</p>
            <AdjustmentForm slug={tenantSlug} variants={options} canCost={showCost} canAdjust={can(actor, "inventory.adjust")} currency={actor.currency} />
          </div>
          <div className="card p-5 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">What this ledger guarantees</p>
            <ul className="mt-2 space-y-1.5">
              <li>• Weighted-average costing; each sale locks the balance row and snapshots unit cost as COGS.</li>
              <li>• Negative stock is denied. Services and untracked products never move stock.</li>
              <li>• Returns restock at the original cost; damaged goods do not re-enter sellable stock.</li>
              <li>• A database trigger makes movements, journals and audit entries append-only.</li>
            </ul>
            <p className="mt-3 text-[0.74rem] text-ink-faint">
              Not in this release: transfers between branches, physical stock counts, lots/expiry, serial or IMEI tracking,
              quarantine and in-transit buckets, and FIFO costing. The reserved column exists for future workflows and
              currently stays at zero.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

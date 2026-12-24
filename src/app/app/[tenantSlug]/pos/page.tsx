import { sql } from "drizzle-orm";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { registers } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice } from "@/components/ui";
import OpenShiftPanel from "@/components/pos/OpenShiftPanel";
import PosClient, { type PosCustomer, type PosVariant } from "@/components/pos/PosClient";
import { listHeldCarts } from "@/lib/services/sales";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Counter POS" };

type ShiftRow = {
  id: string; register_id: string; opened_at: string; opening_float: string; register_name: string; cashier_name: string;
};

export default async function PosPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);

  if (!actor.modules.includes("pos") || !(can(actor, "sales.finalize") || can(actor, "sales.quote"))) {
    return (
      <div>
        <PageHeader eyebrow="Counter" title="Counter billing" />
        <Notice tone="warn">
          {!actor.modules.includes("pos")
            ? "The POS module is not enabled for this business. Enable it in Settings → Modules (it needs the invoicing module)."
            : "Your role cannot use the counter. sales.quote or sales.finalize is required."}
        </Notice>
      </div>
    );
  }

  const registerRows = await db
    .select({ id: registers.id, name: registers.name })
    .from(registers)
    .where(and(eq(registers.tenantId, actor.tenantId), eq(registers.branchId, actor.branchId), eq(registers.isActive, true)))
    .orderBy(asc(registers.createdAt));

  const shiftRes = await db.execute(sql`
    select s.id, s.register_id, s.opened_at::text as opened_at, s.opening_float::text as opening_float,
           r.name as register_name, u.name as cashier_name
    from shifts s
    join registers r on r.id = s.register_id
    join users u on u.id = s.opened_by
    where s.tenant_id = ${actor.tenantId} and s.branch_id = ${actor.branchId} and s.status = 'open'
    order by s.opened_at limit 1
  `);
  const shift = (shiftRes.rows as ShiftRow[])[0];

  if (!shift) {
    return (
      <div>
        <PageHeader
          eyebrow={`Counter · ${actor.branchName}`}
          title="Counter billing"
          description="The register is closed. Open a shift with your opening float — billing, tenders and cash refunds are tied to that shift."
        />
        <OpenShiftPanel slug={tenantSlug} registers={registerRows} currency={actor.currency} />
      </div>
    );
  }

  const variantRes = await db.execute(sql`
    select v.id, v.name as variant_name, v.sku, v.barcode, v.sale_price::text as sale_price,
           i.name as item_name, i.type as item_type, i.unit_code, i.track_stock,
           tc.name as tax_name, tc.kind as tax_kind, tc.rate::text as tax_rate,
           coalesce(c.name, 'Uncategorised') as category,
           greatest(coalesce(b.quantity, 0) - coalesce(b.reserved, 0), 0)::text as available,
           coalesce(b.quantity, 0)::text as on_hand, v.reorder_level::text as reorder_level
    from variants v
    join items i on i.id = v.item_id and i.status = 'active'
    join tax_classes tc on tc.id = i.tax_class_id
    left join categories c on c.id = i.category_id
    left join stock_balances b on b.variant_id = v.id and b.branch_id = ${actor.branchId} and b.tenant_id = ${actor.tenantId}
    where v.tenant_id = ${actor.tenantId} and v.status = 'active'
    order by coalesce(c.sort_order, 0), c.name nulls last, i.name, v.name
    limit 600
  `);
  const variants: PosVariant[] = (variantRes.rows as {
    id: string; variant_name: string; sku: string; barcode: string | null; sale_price: string; item_name: string;
    item_type: string; unit_code: string; track_stock: boolean; tax_name: string; tax_kind: string; tax_rate: string;
    category: string; available: string; on_hand: string; reorder_level: string;
  }[]).map((r) => ({
    id: r.id,
    itemName: r.item_name,
    variantName: r.variant_name,
    sku: r.sku,
    barcode: r.barcode,
    salePrice: r.sale_price,
    itemType: r.item_type,
    unitCode: r.unit_code,
    trackStock: r.track_stock,
    taxName: r.tax_name,
    taxKind: r.tax_kind,
    taxRate: r.tax_rate,
    category: r.category,
    available: r.available,
    onHand: r.on_hand,
    reorderLevel: r.reorder_level,
  }));

  const customerRes = await db.execute(sql`
    select id, name, gstin, state_code, credit_limit::text as credit_limit
    from customers
    where tenant_id = ${actor.tenantId} and status = 'active'
    order by name
    limit 400
  `);
  const customers: PosCustomer[] = (customerRes.rows as { id: string; name: string; gstin: string | null; state_code: string | null; credit_limit: string }[]).map((c) => ({
    id: c.id,
    name: c.name,
    gstin: c.gstin,
    stateCode: c.state_code,
    creditLimit: c.credit_limit,
  }));

  const held = (await listHeldCarts(actor)).map((cart) => ({
    id: cart.id,
    label: cart.label,
    createdAt: cart.createdAt,
    payload: cart.payload,
  }));

  if (variants.length === 0) {
    return (
      <div>
        <PageHeader eyebrow={`Counter · ${shift.register_name}`} title="Counter billing" />
        <Notice tone="warn">
          No active items in the catalogue. Add items in Catalogue (or enable the catalogue module) before opening the
          counter. A register shift is already open for {shift.register_name}.
        </Notice>
      </div>
    );
  }

  return (
    <PosClient
      slug={tenantSlug}
      currency={actor.currency}
      cashierName={actor.userName}
      shift={{ id: shift.id, registerId: shift.register_id, registerName: shift.register_name, openedAt: shift.opened_at, openingFloat: shift.opening_float }}
      variants={variants}
      customers={customers}
      initialHeld={held}
      canCredit={can(actor, "sales.credit.approve")}
      canOverrideDiscount={can(actor, "sales.discount.override")}
      discountThreshold={actor.discountApprovalPercent}
      gstRegistered={Boolean(actor.gstin)}
      pricesIncludeTax={actor.pricesIncludeTax}
    />
  );
}

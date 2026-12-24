import Link from "next/link";
import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, EmptyState, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import CatalogTable, { type CatalogRow } from "@/components/catalog/CatalogTable";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Catalogue" };

export default async function CatalogPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;

  if (!can(actor, "catalog.read")) {
    return (
      <div>
        <PageHeader eyebrow="Catalogue" title="Items & services" />
        <Notice tone="warn">Your role does not include viewing the catalogue.</Notice>
      </div>
    );
  }

  const showCost = can(actor, "catalog.cost.read");
  const showStock = actor.modules.includes("inventory") && can(actor, "inventory.read");
  const costExpr = showCost ? sql`v.purchase_cost::text` : sql`null::text`;
  const stockExpr = showStock ? sql`coalesce(b.quantity, 0)::text` : sql`null::text`;
  const availExpr = showStock ? sql`greatest(coalesce(b.quantity, 0) - coalesce(b.reserved, 0), 0)::text` : sql`null::text`;

  const res = await db.execute(sql`
    select i.id as item_id, i.name as item_name, i.type, i.track_stock, i.status as item_status,
           coalesce(c.name, 'Uncategorised') as category,
           v.id as variant_id, v.name as variant_name, v.sku, v.barcode, v.sale_price::text as sale_price,
           ${costExpr} as purchase_cost, v.reorder_level::text as reorder_level, v.status,
           tc.name as tax_name, i.unit_code,
           ${stockExpr} as on_hand, ${availExpr} as available
    from variants v
    join items i on i.id = v.item_id and i.tenant_id = v.tenant_id
    join tax_classes tc on tc.id = i.tax_class_id
    left join categories c on c.id = i.category_id
    left join stock_balances b on b.variant_id = v.id and b.branch_id = ${actor.branchId} and b.tenant_id = ${actor.tenantId}
    where v.tenant_id = ${actor.tenantId}
    order by (v.status = 'archived'), coalesce(c.name, 'Uncategorised'), i.name, v.name
    limit 800
  `);
  const rows: CatalogRow[] = (res.rows as {
    item_id: string; item_name: string; type: string; track_stock: boolean; item_status: string; category: string;
    variant_id: string; variant_name: string; sku: string; barcode: string | null; sale_price: string;
    purchase_cost: string | null; reorder_level: string; status: string; tax_name: string; unit_code: string;
    on_hand: string | null; available: string | null;
  }[]).map((r) => ({
    variantId: r.variant_id,
    itemId: r.item_id,
    itemName: r.item_name,
    variantName: r.variant_name,
    type: r.type,
    category: r.category,
    sku: r.sku,
    unitCode: r.unit_code,
    taxName: r.tax_name,
    salePrice: r.sale_price,
    purchaseCost: r.purchase_cost,
    reorderLevel: r.reorder_level,
    barcode: r.barcode,
    status: r.item_status === "active" && r.status === "active" ? "active" : "archived",
    trackStock: r.track_stock,
    onHand: r.on_hand,
    available: r.available,
  }));

  return (
    <div>
      <PageHeader
        eyebrow="Catalogue"
        title="Items & services"
        description="Products carry stock; services never do. Prices and costs are shown according to your role; every price change is audited and never rewrites an issued invoice."
        actions={
          can(actor, "catalog.write") ? (
            <Link href={`${base}/catalog/new`} className="btn btn-primary btn-sm">
              <Icon name="plus" className="h-4 w-4" /> New item
            </Link>
          ) : null
        }
      />
      {!showCost ? (
        <Notice tone="info" className="mb-4">
          Cost prices are hidden for your role. Selling prices and tax classes are shown; margin and stock value appear
          only for users with <span className="mono">catalog.cost.read</span>.
        </Notice>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          title="No items yet"
          description="Add your first product or service. Set a selling price, choose a tax class, and (for stocked products) record opening stock at cost."
          action={can(actor, "catalog.write") ? <Link href={`${base}/catalog/new`} className="btn btn-primary btn-sm">Create your first item</Link> : undefined}
        />
      ) : (
        <div className="card overflow-hidden">
          <CatalogTable
            slug={tenantSlug}
            rows={rows}
            canWrite={can(actor, "catalog.write")}
            canArchive={can(actor, "catalog.archive")}
            canCost={showCost}
            showStock={showStock}
            currency={actor.currency}
          />
        </div>
      )}
      <p className="mt-4 text-[0.74rem] leading-relaxed text-ink-faint">
        {rows.length} catalogue line{rows.length === 1 ? "" : "s"} (variants). Archiving keeps every historical invoice
        and stock movement intact and blocks the item from new bills. Stock shown is for {actor.branchName} only.
        {showStock ? "" : " Enable the stock module or ask for inventory.read to see stock here."}
      </p>
    </div>
  );
}

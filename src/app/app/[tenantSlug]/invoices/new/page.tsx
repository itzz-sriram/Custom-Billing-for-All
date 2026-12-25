import Link from "next/link";
import type { Metadata } from "next";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customers, tenants } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import NewInvoiceForm, { type DraftCustomer, type DraftVariant } from "@/components/invoice/NewInvoiceForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New invoice draft" };

export default async function NewInvoicePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;

  if (!actor.modules.includes("invoices") || !can(actor, "sales.draft.create")) {
    return (
      <div>
        <PageHeader eyebrow="Sell" title="New invoice draft" />
        <Notice tone="warn">
          {!actor.modules.includes("invoices")
            ? "The invoicing module is not enabled for this business."
            : "Your role cannot create draft invoices. Ask for sales.draft.create."}
        </Notice>
      </div>
    );
  }

  const customerRows = await db
    .select({
      id: customers.id, name: customers.name, gstin: customers.gstin, stateCode: customers.stateCode,
      creditLimit: customers.creditLimit, creditDays: customers.creditDays,
    })
    .from(customers)
    .where(and(eq(customers.tenantId, actor.tenantId), eq(customers.status, "active")))
    .orderBy(customers.name);
  const variantRes = await db.execute(sql`
    select v.id, v.name as variant_name, v.sku, v.sale_price::text as price, i.name as item_name, i.type, i.unit_code,
           tc.name as tax_name, tc.rate::text as tax_rate, tc.kind as tax_kind, i.track_stock
    from variants v
    join items i on i.id = v.item_id
    join tax_classes tc on tc.id = i.tax_class_id
    where v.tenant_id = ${actor.tenantId} and v.status = 'active' and i.status = 'active'
    order by i.name, v.name
    limit 500
  `);
  const variants: DraftVariant[] = (variantRes.rows as {
    id: string; variant_name: string; sku: string; price: string; item_name: string; type: string; unit_code: string;
    tax_name: string; tax_rate: string; tax_kind: string; track_stock: boolean;
  }[]).map((r) => ({
    id: r.id,
    name: r.variant_name && r.variant_name !== "Default" ? `${r.item_name} — ${r.variant_name}` : r.item_name,
    sku: r.sku,
    unitCode: r.unit_code,
    price: r.price,
    taxName: r.tax_name,
    taxRate: r.tax_rate,
    taxKind: r.tax_kind,
    trackStock: r.track_stock,
    type: r.type,
  }));
  const [tenantRow] = await db
    .select({ defaultInvoiceNotes: tenants.defaultInvoiceNotes })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  const customerList: DraftCustomer[] = customerRows;

  return (
    <div>
      <PageHeader
        eyebrow="Sell"
        title="Prepare an invoice draft"
        description="For credit sales, B2B supply and services. Stock and books are untouched until the draft is finalised."
        actions={
          <Link href={`${base}/invoices`} className="btn btn-outline btn-sm">
            <Icon name="chevron" className="h-4 w-4 rotate-180" /> All invoices
          </Link>
        }
      />
      {!actor.gstin ? (
        <Notice tone="info" className="mb-5">
          This business has no GSTIN on record, so documents are issued as <strong>bills of supply</strong> without GST.
          An owner can add a GSTIN in Settings → Business profile after validating it.
        </Notice>
      ) : null}
      <NewInvoiceForm
        slug={tenantSlug}
        customers={customerList}
        variants={variants}
        defaultDate={actor.businessDate}
        sellerState={actor.branchStateCode}
        pricesIncludeTax={actor.pricesIncludeTax}
        defaultNotes={tenantRow?.defaultInvoiceNotes ?? ""}
      />
    </div>
  );
}

import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice } from "@/components/ui";
import PurchasesClient, { type PBill, type PReceipt, type PS, type PVariant } from "@/components/purchases/PurchasesClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Purchases" };

export default async function PurchasesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const tenantId = actor.tenantId;
  const branchId = actor.branchId;

  if (!actor.modules.includes("purchases")) {
    return (
      <div>
        <PageHeader eyebrow="Stock & supply" title="Purchases" />
        <Notice tone="warn">
          The purchases module is not enabled for this business. It requires the stock ledger module; an owner or manager
          can enable it in Settings → Modules. Stock adjustments still work from Inventory.
        </Notice>
      </div>
    );
  }
  if (!can(actor, "purchases.read")) {
    return (
      <div>
        <PageHeader eyebrow="Stock & supply" title="Purchases" />
        <Notice tone="warn">Your role does not include viewing purchases.</Notice>
      </div>
    );
  }

  const canWrite = can(actor, "purchases.write");
  const showCost = can(actor, "catalog.cost.read");
  const supRes = await db.execute(sql`
    select id, name, gstin, state_code from suppliers
    where tenant_id = ${tenantId} and status = 'active' order by name limit 300
  `);
  const suppliers: PS[] = (supRes.rows as { id: string; name: string; gstin: string | null; state_code: string | null }[]).map((s) => ({ id: s.id, name: s.name, gstin: s.gstin, stateCode: s.state_code }));

  const recRes = await db.execute(sql`
    select gr.id, gr.number, gr.received_at::text as received_at, gr.subtotal::text as subtotal, s.name as supplier_name,
           pb.id as bill_id, pb.number as bill_number
    from goods_receipts gr
    join suppliers s on s.id = gr.supplier_id
    left join purchase_bills pb on pb.receipt_id = gr.id and pb.tenant_id = gr.tenant_id
    where gr.tenant_id = ${tenantId} and gr.branch_id = ${branchId}
    order by gr.received_at desc limit 40
  `);
  const receipts: PReceipt[] = (recRes.rows as { id: string; number: string; received_at: string; subtotal: string; supplier_name: string; bill_id: string | null; bill_number: string | null }[]).map((r) => ({
    id: r.id, number: r.number, supplierName: r.supplier_name, receivedAt: r.received_at, subtotal: r.subtotal, billId: r.bill_id, billNumber: r.bill_number,
  }));

  const billRes = await db.execute(sql`
    select pb.id, pb.number, s.name as supplier_name, pb.supplier_invoice_no, pb.supplier_invoice_date::text as supplier_invoice_date,
           pb.due_date::text as due_date, pb.subtotal::text as subtotal, pb.tax_total::text as tax_total, pb.grand_total::text as grand_total,
           coalesce((select sum(ba.amount) from bill_allocations ba where ba.bill_id = pb.id and ba.tenant_id = pb.tenant_id), 0)::text as paid
    from purchase_bills pb join suppliers s on s.id = pb.supplier_id
    where pb.tenant_id = ${tenantId} and pb.branch_id = ${branchId}
    order by pb.created_at desc limit 40
  `);
  const bills: PBill[] = (billRes.rows as {
    id: string; number: string; supplier_name: string; supplier_invoice_no: string; supplier_invoice_date: string; due_date: string | null;
    subtotal: string; tax_total: string; grand_total: string; paid: string;
  }[]).map((b) => ({
    id: b.id, number: b.number, supplierName: b.supplier_name, supplierInvoiceNo: b.supplier_invoice_no, supplierInvoiceDate: b.supplier_invoice_date,
    dueDate: b.due_date, subtotal: b.subtotal, taxTotal: b.tax_total, grandTotal: b.grand_total, paid: b.paid,
  }));

  const costExpr = showCost ? sql`v.purchase_cost::text` : sql`null::text`;
  const varRes = await db.execute(sql`
    select v.id, i.name as item_name, v.name as variant_name, v.sku, i.unit_code, ${costExpr} as purchase_cost
    from variants v join items i on i.id = v.item_id
    where v.tenant_id = ${tenantId} and v.status = 'active' and i.status = 'active' and i.type = 'product' and i.track_stock = true
    order by i.name, v.name limit 500
  `);
  const variants: PVariant[] = (varRes.rows as { id: string; item_name: string; variant_name: string; sku: string; unit_code: string; purchase_cost: string | null }[]).map((v) => ({
    id: v.id, label: v.variant_name && v.variant_name !== "Default" ? `${v.item_name} — ${v.variant_name}` : v.item_name, sku: v.sku, unit: v.unit_code, lastCost: v.purchase_cost,
  }));

  return (
    <div>
      <PageHeader
        eyebrow={`Stock & supply · ${actor.branchName}`}
        title="Purchases"
        description="Receive goods, value them at cost, then match each delivery to the supplier's bill. Payables and input tax are posted from the same documents you see here."
      />
      <PurchasesClient
        slug={tenantSlug}
        currency={actor.currency}
        businessDate={actor.businessDate}
        suppliers={suppliers}
        receipts={receipts}
        bills={bills}
        variants={variants}
        canWrite={canWrite}
        canSuppliers={can(actor, "suppliers.write")}
      />
    </div>
  );
}

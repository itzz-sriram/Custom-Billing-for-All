import { type NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ok, route } from "@/lib/server/api";
import { loadActorFromRequest } from "@/lib/server/context";
import { requirePermission } from "@/lib/guards";
import { ApiError } from "@/lib/errors";
import { writeAudit } from "@/lib/services/core";

/** Neutralise spreadsheet formula injection before writing a CSV cell. */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export async function GET(req: NextRequest) {
  return route("exports.invoices", async () => {
    const slug = req.nextUrl.searchParams.get("tenant") ?? "";
    if (!slug) throw new ApiError("VALIDATION_ERROR", "tenant query parameter is required");
    const actor = await loadActorFromRequest(slug);
    requirePermission(actor, "tenant.export");
    const res = await db.execute(sql`
      select i.number, i.invoice_date::text as invoice_date, i.doc_type, i.status, i.customer_name, i.customer_gstin,
             i.supply_type, i.currency, i.taxable_total::text as taxable, i.exempt_total::text as exempt,
             i.tax_total::text as tax, i.rounding_adjustment::text as rounding, i.grand_total::text as grand,
             coalesce((select sum(pa.amount) from payment_allocations pa where pa.invoice_id = i.id), 0)::text as paid,
             coalesce((select sum(cn.grand_total) from credit_notes cn where cn.invoice_id = i.id), 0)::text as credited,
             coalesce((select sum(cn.refund_amount) from credit_notes cn where cn.invoice_id = i.id), 0)::text as refunded
      from invoices i
      where i.tenant_id = ${actor.tenantId}
      order by i.invoice_date desc, i.created_at desc
      limit 5000
    `);
    const rows = res.rows as Record<string, unknown>[];
    const header = [
      "number", "invoice_date", "doc_type", "status", "customer_name", "customer_gstin", "supply_type", "currency",
      "taxable_total", "exempt_total", "tax_total", "rounding", "grand_total", "paid", "credited", "refunded", "balance",
    ];
    const lines = [header.join(",")];
    for (const r of rows) {
      const balance = (Number(r.grand) - Number(r.paid) - Number(r.credited) + Number(r.refunded)).toFixed(2);
      lines.push(
        [
          r.number, r.invoice_date, r.doc_type, r.status, r.customer_name, r.customer_gstin, r.supply_type, r.currency,
          r.taxable, r.exempt, r.tax, r.rounding, r.grand, r.paid, r.credited, r.refunded, balance,
        ]
          .map(csvCell)
          .join(","),
      );
    }
    await writeAudit(db, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "data.exported",
      entityType: "invoices",
      summary: `Invoices CSV export (${rows.length} rows)`,
      metadata: { rows: rows.length, format: "csv" },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(`\uFEFF${lines.join("\r\n")}\r\n`, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="invoices-${actor.tenantSlug}-${stamp}.csv"`,
        "cache-control": "no-store",
      },
    });
  });
}

export const dynamic = "force-dynamic";

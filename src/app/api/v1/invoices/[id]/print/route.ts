import { type NextRequest } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { apiActor, ok, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { ApiError } from "@/lib/errors";
import { requirePermission } from "@/lib/guards";
import { writeAudit } from "@/lib/services/core";

/** Log a print/reprint attempt. Printing never re-posts anything; copy numbers are tracked. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("invoices.print.log", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "invoices.read");
    const { id } = await ctx.params;
    const invoiceId = requireUuid(id, "invoiceId");
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: invoices.id, number: invoices.number, status: invoices.status })
        .from(invoices)
        .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId)))
        .limit(1);
      const invoice = rows[0];
      if (!invoice) throw new ApiError("NOT_FOUND", "Invoice not found");
      const countRes = await tx.execute(sql`
        select count(*)::int as copies from audit_events
        where tenant_id = ${actor.tenantId} and action = 'document.printed'
          and entity_type = 'invoice' and entity_id = ${invoiceId}
      `);
      const copyNo = (((countRes.rows as { copies: number }[])[0]?.copies ?? 0) + 1) as number;
      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "document.printed",
        entityType: "invoice",
        entityId: invoiceId,
        summary: `${invoice.number ?? "Draft"} printed (copy ${copyNo}${copyNo > 1 ? ", reprint" : ""})`,
        metadata: { invoiceId, number: invoice.number, copyNo, reprint: copyNo > 1 },
      });
      return { copyNo, number: invoice.number, issued: invoice.status === "issued" };
    });
    return ok(result);
  });
}

export const dynamic = "force-dynamic";

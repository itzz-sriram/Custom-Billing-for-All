import { type NextRequest } from "next/server";
import { apiActor, ok, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { deleteDraftInvoice } from "@/lib/services/sales";

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("invoices.draft.delete", async () => {
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    await deleteDraftInvoice(actor, requireUuid(id, "invoiceId"));
    return ok({ deleted: true });
  });
}

export const dynamic = "force-dynamic";

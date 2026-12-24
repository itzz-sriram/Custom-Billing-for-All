import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { finalizeDraftInvoice } from "@/lib/services/sales";

const schema = z.object({}).passthrough();

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("invoices.finalize", async () => {
    const key = idempotencyKey(req);
    await parseJson(req, schema);
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    const result = await finalizeDraftInvoice(actor, requireUuid(id, "invoiceId"), key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

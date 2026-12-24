import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { createReturn } from "@/lib/services/sales";

const schema = z.object({
  lines: z
    .array(
      z.object({
        invoiceLineId: z.string().uuid(),
        quantity: z.string().regex(/^\d+(\.\d{1,6})?$/),
        disposition: z.enum(["restock", "quarantine", "damaged", "not_returned"]),
      }),
    )
    .min(1)
    .max(100),
  reason: z.string().trim().min(3).max(300),
  refundMethod: z.enum(["none", "cash", "bank"]),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("invoices.returns.create", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    const input = await parseJson(req, schema);
    const result = await createReturn(actor, requireUuid(id, "invoiceId"), input, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

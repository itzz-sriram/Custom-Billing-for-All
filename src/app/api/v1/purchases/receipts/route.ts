import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { requireModule } from "@/lib/guards";
import { createGoodsReceipt } from "@/lib/services/purchases";

const schema = z.object({
  supplierId: z.string().uuid(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.string().regex(/^\d+(\.\d{1,6})?$/),
        unitCost: z.string().regex(/^\d+(\.\d{1,2})?$/),
      }),
    )
    .min(1)
    .max(100),
  note: z.string().trim().max(300).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("purchases.receipts.create", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    requireModule(actor, "purchases");
    const input = await parseJson(req, schema);
    const result = await createGoodsReceipt(actor, input, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

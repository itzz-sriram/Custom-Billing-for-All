import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { requireModule } from "@/lib/guards";
import { adjustStock } from "@/lib/services/purchases";

const schema = z.object({
  variantId: z.string().uuid(),
  direction: z.enum(["in", "out"]),
  quantity: z.string().regex(/^\d+(\.\d{1,6})?$/),
  reason: z.string().trim().min(3).max(200),
  unitCost: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("inventory.adjustments.create", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    requireModule(actor, "inventory");
    const input = await parseJson(req, schema);
    const result = await adjustStock(actor, input, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

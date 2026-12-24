import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { requireModule } from "@/lib/guards";
import { createPurchaseBill } from "@/lib/services/purchases";

const schema = z.object({
  receiptId: z.string().uuid(),
  supplierInvoiceNo: z.string().trim().min(1).max(60),
  supplierInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("purchases.bills.create", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    requireModule(actor, "purchases");
    const input = await parseJson(req, schema);
    const result = await createPurchaseBill(actor, input, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

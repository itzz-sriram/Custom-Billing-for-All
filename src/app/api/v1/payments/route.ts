import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { recordCustomerReceipt, recordSupplierPayment } from "@/lib/services/payments";

const method = z.enum(["cash", "upi", "card", "bank"]);
const amount = z.string().regex(/^\d+(\.\d{1,2})?$/);
const schema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("customer_receipt"),
    invoiceId: z.string().uuid(),
    amount,
    method,
    reference: z.string().trim().max(80).nullable().optional(),
    note: z.string().trim().max(300).nullable().optional(),
  }),
  z.object({
    type: z.literal("supplier_payment"),
    billId: z.string().uuid(),
    amount,
    method,
    reference: z.string().trim().max(80).nullable().optional(),
    note: z.string().trim().max(300).nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  return route("payments.record", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    if (input.type === "customer_receipt") {
      const result = await recordCustomerReceipt(actor, input, key);
      return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
    }
    const result = await recordSupplierPayment(actor, input, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, idempotencyKey, ok, parseJson, route } from "@/lib/server/api";
import { finalizeSale } from "@/lib/services/sales";

const dec = z.string().regex(/^\d+(\.\d{1,6})?$/, "Expected a decimal string");
const schema = z.object({
  branchId: z.string().uuid().optional(),
  registerId: z.string().uuid(),
  customerId: z.string().uuid().nullable().optional(),
  lines: z
    .array(
      z.object({
        clientLineId: z.string().max(40).optional(),
        variantId: z.string().uuid(),
        quantity: dec,
      }),
    )
    .min(1)
    .max(200),
  discount: z
    .object({
      kind: z.enum(["percent", "amount"]),
      value: z.string().regex(/^\d+(\.\d{1,2})?$/),
      reason: z.string().trim().max(200).nullable().optional(),
    })
    .nullable()
    .optional(),
  tenders: z
    .array(
      z.object({
        method: z.enum(["cash", "upi", "card", "bank"]),
        amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
        reference: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .max(8),
  creditApproved: z.boolean().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  quoteId: z.string().uuid(),
  quoteHash: z.string().min(16).max(128),
});

export async function POST(req: NextRequest) {
  return route("pos.sales.finalize", async () => {
    const key = idempotencyKey(req);
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    const result = await finalizeSale(actor, { ...input, branchId: input.branchId ?? actor.branchId }, key);
    return ok(result, result.replayed ? 200 : 201, Boolean(result.replayed));
  });
}

export const dynamic = "force-dynamic";

import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { createDraftInvoice } from "@/lib/services/sales";

const schema = z.object({
  customerId: z.string().uuid(),
  lines: z
    .array(z.object({ variantId: z.string().uuid(), quantity: z.string().regex(/^\d+(\.\d{1,6})?$/) }))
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
  notes: z.string().trim().max(500).nullable().optional(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("invoices.draft.create", async () => {
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    const result = await createDraftInvoice(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

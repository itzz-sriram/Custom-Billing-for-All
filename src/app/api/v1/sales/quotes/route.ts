import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { calculateQuote } from "@/lib/services/sales";

const dec = z.string().regex(/^\d+(\.\d{1,6})?$/, "Expected a decimal string");
const schema = z.object({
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
});

export async function POST(req: NextRequest) {
  return route("sales.quotes.calculate", async () => {
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    const quote = await calculateQuote(actor, input);
    return ok(quote, 200);
  });
}

export const dynamic = "force-dynamic";

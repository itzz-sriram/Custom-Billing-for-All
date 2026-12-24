import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { updateVariant } from "@/lib/services/catalog";

const schema = z.object({
  salePrice: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  purchaseCost: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  reorderLevel: z.string().regex(/^\d+(\.\d{1,3})?$/).optional(),
  barcode: z.string().trim().max(48).nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
});

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("catalog.variants.update", async () => {
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    const input = await parseJson(req, schema);
    await updateVariant(actor, requireUuid(id, "variantId"), input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

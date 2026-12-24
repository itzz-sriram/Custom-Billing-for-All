import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { createItem } from "@/lib/services/catalog";
import { requirePermission } from "@/lib/guards";

const dec = z.string().regex(/^\d+(\.\d{1,6})?$/, "Expected a decimal string");
const moneyInput = z.string().regex(/^\d+(\.\d{1,2})?$/, "Expected an amount with at most 2 decimals");
const schema = z.object({
  type: z.enum(["product", "service"]),
  name: z.string().trim().min(2).max(120),
  categoryName: z.string().trim().max(60).nullable().optional(),
  unitCode: z.string().trim().min(2).max(6),
  sku: z.string().trim().min(1).max(39),
  barcode: z.string().trim().max(48).nullable().optional(),
  salePrice: moneyInput,
  purchaseCost: moneyInput.nullable().optional(),
  taxClassId: z.string().uuid(),
  trackStock: z.boolean().optional(),
  description: z.string().trim().max(400).nullable().optional(),
  reorderLevel: dec.nullable().optional(),
  openingStockQty: dec.nullable().optional(),
  openingStockCost: moneyInput.nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("catalog.items.create", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "catalog.write");
    const input = await parseJson(req, schema);
    const result = await createItem(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

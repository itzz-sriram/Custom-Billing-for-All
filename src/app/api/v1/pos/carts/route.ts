import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireModule, requirePermission } from "@/lib/guards";
import { holdCart, listHeldCarts } from "@/lib/services/sales";

const schema = z.object({
  registerId: z.string().uuid().nullable().optional(),
  customerId: z.string().uuid().nullable().optional(),
  label: z.string().trim().max(60).nullable().optional(),
  payload: z.unknown(),
});

export async function GET(req: NextRequest) {
  return route("pos.carts.list", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "sales.quote");
    requireModule(actor, "pos");
    const items = await listHeldCarts(actor);
    return ok({ items });
  });
}

export async function POST(req: NextRequest) {
  return route("pos.carts.hold", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "sales.quote");
    requireModule(actor, "pos");
    const input = await parseJson(req, schema);
    const result = await holdCart(actor, { ...input, payload: input.payload ?? {} });
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

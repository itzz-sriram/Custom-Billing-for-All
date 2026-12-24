import { type NextRequest } from "next/server";
import { apiActor, ok, route } from "@/lib/server/api";
import { requireModule, requirePermission } from "@/lib/guards";
import { requireUuid } from "@/lib/ids";
import { ApiError } from "@/lib/errors";
import { discardHeldCart, resumeHeldCart } from "@/lib/services/sales";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; action: string }> }) {
  return route("pos.carts.action", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "sales.quote");
    requireModule(actor, "pos");
    const { id, action } = await ctx.params;
    const cartId = requireUuid(id, "cartId");
    if (action === "resume") {
      const result = await resumeHeldCart(actor, cartId);
      return ok(result);
    }
    if (action === "discard") {
      await discardHeldCart(actor, cartId);
      return ok({ discarded: true });
    }
    throw new ApiError("NOT_FOUND", "Unknown cart action");
  });
}

export const dynamic = "force-dynamic";

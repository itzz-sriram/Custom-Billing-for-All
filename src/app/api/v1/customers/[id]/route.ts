import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { updateCustomer } from "@/lib/services/catalog";

const schema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  stateCode: z.string().trim().max(2).nullable().optional(),
  billingAddress: z.string().trim().max(300).nullable().optional(),
  creditLimit: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional(),
  creditDays: z.number().int().min(0).max(365).nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
});

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("customers.update", async () => {
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    const input = await parseJson(req, schema);
    await updateCustomer(actor, requireUuid(id, "customerId"), input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";

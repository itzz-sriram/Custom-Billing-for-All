import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { createCustomer } from "@/lib/services/catalog";

const schema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  stateCode: z.string().trim().max(2).nullable().optional(),
  billingAddress: z.string().trim().max(300).nullable().optional(),
  creditLimit: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional(),
  creditDays: z.number().int().min(0).max(365).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("customers.create", async () => {
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    const result = await createCustomer(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

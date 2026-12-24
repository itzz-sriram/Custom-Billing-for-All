import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { createRegister } from "@/lib/services/tenancy";
import { requirePermission } from "@/lib/guards";

const schema = z.object({
  branchId: z.string().uuid(),
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().max(8).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("registers.create", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "settings.write");
    const input = await parseJson(req, schema);
    const result = await createRegister(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

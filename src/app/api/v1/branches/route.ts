import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { createBranch } from "@/lib/services/tenancy";
import { requirePermission } from "@/lib/guards";

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().length(2),
  code: z.string().trim().max(8).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  timezone: z.string().trim().max(64).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("branches.create", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "settings.write");
    const input = await parseJson(req, schema);
    const result = await createBranch(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

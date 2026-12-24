import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireModule } from "@/lib/guards";
import { openShift } from "@/lib/services/sales";

const schema = z.object({
  registerId: z.string().uuid(),
  openingFloat: z.string().regex(/^\d+(\.\d{1,2})?$/),
});

export async function POST(req: NextRequest) {
  return route("shifts.open", async () => {
    const actor = await apiActor(req);
    requireModule(actor, "pos");
    const input = await parseJson(req, schema);
    const result = await openShift(actor, input);
    return ok(result, 201);
  });
}

export const dynamic = "force-dynamic";

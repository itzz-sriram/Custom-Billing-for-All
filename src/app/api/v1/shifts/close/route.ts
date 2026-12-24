import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { closeShift } from "@/lib/services/sales";

const schema = z.object({
  shiftId: z.string().uuid(),
  countedCash: z.string().regex(/^\d+(\.\d{1,2})?$/),
  notes: z.string().trim().max(400).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("shifts.close", async () => {
    const actor = await apiActor(req);
    const input = await parseJson(req, schema);
    const result = await closeShift(actor, input);
    return ok(result);
  });
}

export const dynamic = "force-dynamic";

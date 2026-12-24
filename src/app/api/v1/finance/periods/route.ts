import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireModule } from "@/lib/guards";
import { setPeriodStatus } from "@/lib/services/finance";

const schema = z.object({
  periodId: z.string().uuid(),
  action: z.enum(["close", "reopen"]),
  note: z.string().trim().max(240).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("finance.periods.setStatus", async () => {
    const actor = await apiActor(req);
    requireModule(actor, "finance");
    const input = await parseJson(req, schema);
    const result = await setPeriodStatus(actor, input.periodId, input.action, input.note);
    return ok(result);
  });
}

export const dynamic = "force-dynamic";

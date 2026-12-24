import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/guards";
import { setModuleEnabled } from "@/lib/services/tenancy";

const schema = z.object({ module: z.string().min(2).max(30), enabled: z.boolean() });

export async function PATCH(req: NextRequest) {
  return route("settings.modules.update", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "settings.modules.write");
    const input = await parseJson(req, schema);
    await setModuleEnabled(actor, input.module, input.enabled);
    return ok({ module: input.module, enabled: input.enabled });
  });
}

export const dynamic = "force-dynamic";

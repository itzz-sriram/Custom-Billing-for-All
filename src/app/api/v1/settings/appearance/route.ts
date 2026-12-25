import { type NextRequest } from "next/server";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/guards";
import { appearanceSettingsSchema } from "@/lib/settings/schemas";
import { getTenantAppearance, updateTenantAppearance } from "@/lib/services/appearance";

export async function GET(req: NextRequest) {
  return route("settings.appearance.get", async () => {
    const actor = await apiActor(req);
    return ok(await getTenantAppearance(actor.tenantId));
  });
}

export async function PATCH(req: NextRequest) {
  return route("settings.appearance.update", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "settings.write");
    const input = await parseJson(req, appearanceSettingsSchema);
    const updated = await updateTenantAppearance(actor, input);
    return ok(updated);
  });
}

export const dynamic = "force-dynamic";

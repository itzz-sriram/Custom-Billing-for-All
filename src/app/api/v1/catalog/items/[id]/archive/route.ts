import { type NextRequest } from "next/server";
import { apiActor, ok, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { archiveItem } from "@/lib/services/catalog";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route("catalog.items.archive", async () => {
    const actor = await apiActor(req);
    const { id } = await ctx.params;
    await archiveItem(actor, requireUuid(id, "itemId"));
    return ok({ archived: true });
  });
}

export const dynamic = "force-dynamic";

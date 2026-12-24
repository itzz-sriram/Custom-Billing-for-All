import { type NextRequest } from "next/server";
import { z } from "zod";
import { cookies } from "next/headers";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requireUuid } from "@/lib/ids";
import { ApiError } from "@/lib/errors";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches } from "@/db/schema";

const branchSchema = z.object({ branchId: z.string().uuid() });

export async function POST(req: NextRequest) {
  return route("session.branch", async () => {
    const parsed = await parseJson(req, branchSchema);
    // Resolve actor against the current slug only if it matches the cookie; branch switching is
    // authorised by membership of the branch's tenant.
    const slug = (req.headers.get("x-ub-tenant") ?? "").trim();
    if (!slug) throw new ApiError("VALIDATION_ERROR", "X-UB-Tenant header is required");
    const actor = await apiActor(req);
    requireUuid(parsed.branchId, "branchId");
    const rows = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.tenantId, actor.tenantId), eq(branches.id, parsed.branchId), eq(branches.status, "active")))
      .limit(1);
    if (!rows[0]) throw new ApiError("BRANCH_FORBIDDEN", "Branch is not available for this business");
    const jar = await cookies();
    jar.set("ub_branch", `${actor.tenantId}:${parsed.branchId}`, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return ok({ branchId: parsed.branchId, slug });
  });
}

export const dynamic = "force-dynamic";

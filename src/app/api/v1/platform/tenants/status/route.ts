import { type NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { getSessionUser } from "@/lib/server/auth";
import { ApiError } from "@/lib/errors";
import { setTenantStatus } from "@/lib/services/tenancy";

const schema = z.object({
  tenantId: z.string().uuid(),
  action: z.enum(["suspend", "reactivate"]),
  reason: z.string().trim().max(300).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("platform.tenant.status", async () => {
    assertSameOrigin(req);
    const user = await getSessionUser();
    if (!user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    if (!user.isPlatformAdmin) throw new ApiError("FORBIDDEN", "Platform administrators only");
    const input = await parseJson(req, schema);
    const result = await setTenantStatus({ id: user.id, name: user.name, isPlatformAdmin: user.isPlatformAdmin }, input);
    return ok(result);
  });
}

export const dynamic = "force-dynamic";

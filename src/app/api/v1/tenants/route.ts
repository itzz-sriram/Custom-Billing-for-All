import { type NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { getSessionUser } from "@/lib/server/auth";
import { createTenant } from "@/lib/services/tenancy";
import { ApiError } from "@/lib/errors";
import { STATE_CODES } from "@/lib/india";
import { TEMPLATES } from "@/lib/features";

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  template: z.enum(["retail", "food_service", "services", "wholesale"]),
  stateCode: z.string().refine((v) => STATE_CODES.has(v), "Choose a valid state"),
  gstin: z.string().trim().max(20).nullable().optional(),
  pricesIncludeTax: z.boolean().optional(),
  currency: z.string().trim().max(4).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().email().max(160).nullable().optional().or(z.literal("")),
  addressLine: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  pincode: z.string().trim().max(12).nullable().optional(),
  branchName: z.string().trim().max(80).nullable().optional(),
  registerName: z.string().trim().max(60).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return route("tenants.create", async () => {
    assertSameOrigin(req);
    const user = await getSessionUser();
    if (!user) throw new ApiError("UNAUTHENTICATED", "Sign in to create a business");
    const input = await parseJson(req, schema);
    const keyHeader = req.headers.get("idempotency-key")?.trim() || null;
    const key = keyHeader && keyHeader.length >= 8 && keyHeader.length <= 128 ? keyHeader : null;
    const result = await createTenant(
      { id: user.id, name: user.name, email: user.email },
      { ...input, email: input.email || null, country: "IN", planCode: "starter" },
      key,
    );
    return ok(
      { ...result, templates: Object.keys(TEMPLATES), next: `/app/${result.slug}/dashboard` },
      result.replayed ? 200 : 201,
      result.replayed,
    );
  });
}

export const dynamic = "force-dynamic";

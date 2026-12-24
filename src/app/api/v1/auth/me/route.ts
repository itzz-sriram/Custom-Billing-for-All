import { ok, route } from "@/lib/server/api";
import { getSessionUser } from "@/lib/server/auth";
import { listMembershipsForUser } from "@/lib/services/tenancy";
import { ApiError } from "@/lib/errors";

export async function GET() {
  return route("auth.me", async () => {
    const user = await getSessionUser();
    if (!user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    const memberships = await listMembershipsForUser(user.id);
    return ok({ user, memberships });
  });
}

export const dynamic = "force-dynamic";

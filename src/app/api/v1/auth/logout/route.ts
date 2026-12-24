import { type NextRequest } from "next/server";
import { assertSameOrigin, ok, route } from "@/lib/server/api";
import { revokeCurrentSession } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  return route("auth.logout", async () => {
    assertSameOrigin(req);
    await revokeCurrentSession();
    return ok({ signedOut: true });
  });
}

export const dynamic = "force-dynamic";

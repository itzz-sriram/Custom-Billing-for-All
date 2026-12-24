import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ok, parseJson, route, assertSameOrigin } from "@/lib/server/api";
import { createSession, setSessionCookie } from "@/lib/server/auth";
import { validatePassword } from "@/lib/server/password";
import { registerAccount } from "@/lib/services/tenancy";
import { ApiError } from "@/lib/errors";
import { writeAudit } from "@/lib/services/core";
import { db } from "@/db";

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: "Please accept the terms to continue" }) }),
});

export async function POST(req: NextRequest) {
  return route("auth.register", async () => {
    assertSameOrigin(req);
    const input = await parseJson(req, schema);
    const weak = validatePassword(input.password);
    if (weak) throw new ApiError("VALIDATION_ERROR", weak, { field: "password" });
    const user = await registerAccount(input);
    await writeAudit(db, {
      tenantId: null,
      actorUserId: user.id,
      actorName: user.name,
      actorType: "user",
      action: "auth.registered",
      entityType: "user",
      entityId: user.id,
      summary: `Account created for ${user.email}`,
    });
    const token = await createSession(user.id, req.headers.get("user-agent"));
    await setSessionCookie(token);
    return ok({ user }, 201);
  });
}

export const dynamic = "force-dynamic";

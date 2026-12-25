import { type NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { createSession, setSessionCookie } from "@/lib/server/auth";
import { authenticate } from "@/lib/services/tenancy";
import { ApiError } from "@/lib/errors";
import { writeAudit } from "@/lib/services/core";
import { db } from "@/db";

const schema = z.object({
  email: z.string().trim().min(3).max(160),
  password: z.string().min(1).max(200),
});

// Best-effort, process-local throttling of repeated failed logins (documented limitation).
const failures = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 8;

function clientKey(email: string, ip: string): string {
  return `${email.toLowerCase()}|${ip}`;
}

export async function POST(req: NextRequest) {
  return route("auth.login", async () => {
    assertSameOrigin(req);
    const input = await parseJson(req, schema);
    const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
    const key = clientKey(input.email, ip);
    const now = Date.now();
    const entry = failures.get(key);
    if (entry && now - entry.first < WINDOW_MS && entry.count >= MAX_FAILURES) {
      throw new ApiError("RATE_LIMITED", "Too many sign-in attempts. Try again in a few minutes.");
    }
    let user;
    try {
      user = await authenticate(input);
    } catch (error) {
      const fresh = !entry || now - entry.first >= WINDOW_MS;
      failures.set(key, { count: fresh ? 1 : entry.count + 1, first: fresh ? now : entry.first });
      throw error;
    }
    failures.delete(key);
    const token = await createSession(user.id, req.headers.get("user-agent"));
    await setSessionCookie(token);
    await writeAudit(db, {
      tenantId: null,
      actorUserId: user.id,
      actorName: user.name,
      actorType: "user",
      action: "auth.login",
      entityType: "user",
      entityId: user.id,
      summary: "Signed in",
    });
    return ok({ user, next: user.isPlatformAdmin ? "/platform" : "/select-business" });
  });
}

export const dynamic = "force-dynamic";

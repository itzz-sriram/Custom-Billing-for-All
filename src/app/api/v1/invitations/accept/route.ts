import { type NextRequest } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { memberships, staffInvitations, tenants, users } from "@/db/schema";
import { PLANS, type PlanCode } from "@/lib/features";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { createSession, getSessionUser, hashPassword, setSessionCookie, validatePassword } from "@/lib/server/auth";
import { sha256Hex } from "@/lib/hash";
import { ApiError } from "@/lib/errors";
import { writeAudit } from "@/lib/services/core";

const schema = z
  .object({
    token: z.string().min(20).max(200),
    name: z.string().trim().min(2).max(80).optional(),
    password: z.string().min(8).max(128).optional(),
  })
  .strict();

export async function POST(req: NextRequest) {
  return route("invitations.accept", async () => {
    assertSameOrigin(req);
    const input = await parseJson(req, schema);
    const tokenHash = sha256Hex(input.token.trim());
    const currentSession = await getSessionUser();

    const result = await db.transaction(async (tx) => {
      const invRows = await tx
        .select()
        .from(staffInvitations)
        .where(eq(staffInvitations.tokenHash, tokenHash))
        .limit(1)
        .for("update");
      const inv = invRows[0];
      if (!inv) throw new ApiError("NOT_FOUND", "Invitation link is invalid.");
      if (inv.status !== "pending") {
        throw new ApiError("NOT_ALLOWED", "This invitation has already been used or cancelled.");
      }
      if (inv.expiresAt.getTime() < Date.now()) {
        throw new ApiError("QUOTE_EXPIRED", "This invitation link has expired. Ask your administrator for a new link.");
      }

      const [tenant] = await tx
        .select({ id: tenants.id, slug: tenants.slug, name: tenants.name, status: tenants.status, planCode: tenants.planCode })
        .from(tenants)
        .where(eq(tenants.id, inv.tenantId))
        .limit(1)
        .for("update");
      if (!tenant) throw new ApiError("NOT_FOUND", "Business no longer exists.");
      if (tenant.status !== "active") {
        throw new ApiError("TENANT_SUSPENDED", "This business is currently suspended and cannot accept new members.");
      }

      let userId: string;
      let userName: string;
      let createdNewUser = false;

      if (currentSession) {
        if (currentSession.email.toLowerCase() !== inv.email.toLowerCase()) {
          throw new ApiError("FORBIDDEN", `Sign in as ${inv.email} (or sign out first) to accept this invitation.`);
        }
        userId = currentSession.id;
        userName = currentSession.name;
      } else {
        const existingUser = await tx.select().from(users).where(eq(users.email, inv.email)).limit(1);
        if (existingUser[0]) {
          throw new ApiError("UNAUTHENTICATED", `An account for ${inv.email} already exists. Please sign in first, then open this link.`);
        }
        if (!input.name || !input.password) {
          throw new ApiError("VALIDATION_ERROR", "Enter your full name and password to create your account.");
        }
        const pwCheck = validatePassword(input.password);
        if (pwCheck) throw new ApiError("VALIDATION_ERROR", pwCheck);
        const [newUser] = await tx
          .insert(users)
          .values({
            email: inv.email,
            name: input.name.trim(),
            passwordHash: hashPassword(input.password),
          })
          .returning({ id: users.id, name: users.name });
        userId = newUser.id;
        userName = newUser.name;
        createdNewUser = true;
      }

      const existingMem = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, inv.tenantId), eq(memberships.userId, userId)))
        .limit(1);

      if (!existingMem[0]) {
        const countRes = await tx.execute(sql`
          select count(*)::int as cnt from memberships where tenant_id = ${inv.tenantId} and status = 'active'
        `);
        const activeCount = (countRes.rows as { cnt: number }[])[0]?.cnt ?? 0;
        const plan = PLANS[(tenant.planCode as PlanCode) in PLANS ? (tenant.planCode as PlanCode) : "starter"];
        if (activeCount >= plan.limits.staff) {
          throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows up to ${plan.limits.staff} active staff members.`);
        }
        await tx.insert(memberships).values({
          tenantId: inv.tenantId,
          userId,
          roleId: inv.roleId,
          status: "active",
        });
      }

      await tx
        .update(staffInvitations)
        .set({ status: "accepted", acceptedBy: userId, acceptedAt: new Date() })
        .where(eq(staffInvitations.id, inv.id));

      await writeAudit(tx, {
        tenantId: inv.tenantId,
        actorUserId: userId,
        actorName: userName,
        actorType: "user",
        action: "staff.invitation.accepted",
        entityType: "staff_invitation",
        entityId: inv.id,
        summary: `${userName} accepted staff invitation (${inv.email})`,
        metadata: { email: inv.email },
      });

      return { userId, createdNewUser, tenantSlug: tenant.slug, tenantName: tenant.name };
    });

    if (result.createdNewUser) {
      const sessionToken = await createSession(result.userId, req.headers.get("user-agent"));
      await setSessionCookie(sessionToken);
    }

    return ok({ next: `/app/${result.tenantSlug}/dashboard`, tenantName: result.tenantName });
  });
}

export const dynamic = "force-dynamic";

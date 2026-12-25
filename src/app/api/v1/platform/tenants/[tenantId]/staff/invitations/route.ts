import { type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { memberships, roles, staffInvitations, users } from "@/db/schema";
import { assertSameOrigin, ok, parseJson, route } from "@/lib/server/api";
import { requirePlatformTenantContext, requirePlatformTenantCapability } from "@/lib/server/platform-context";
import { randomToken, sha256Hex } from "@/lib/hash";
import { ApiError } from "@/lib/errors";
import { normalizeEmail } from "@/lib/services/tenancy";
import { writeAudit } from "@/lib/services/core";
import { requireUuid } from "@/lib/ids";

const createSchema = z
  .object({
    email: z.string().trim().email().max(160),
    roleId: z.string().uuid(),
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

const cancelSchema = z
  .object({
    invitationId: z.string().uuid(),
  })
  .strict();

export async function GET(_req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.invitations.list", async () => {
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.read");
    const rows = await db
      .select({
        id: staffInvitations.id,
        email: staffInvitations.email,
        roleId: staffInvitations.roleId,
        roleName: roles.name,
        status: staffInvitations.status,
        expiresAt: staffInvitations.expiresAt,
        createdAt: staffInvitations.createdAt,
      })
      .from(staffInvitations)
      .innerJoin(roles, eq(roles.id, staffInvitations.roleId))
      .where(eq(staffInvitations.tenantId, pCtx.tenantId))
      .orderBy(desc(staffInvitations.createdAt));
    return ok({ invitations: rows });
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.invitations.create", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.staff.write");
    const input = await parseJson(req, createSchema);
    const email = normalizeEmail(input.email);

    const roleRows = await db
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(roles)
      .where(and(eq(roles.tenantId, pCtx.tenantId), eq(roles.id, input.roleId)))
      .limit(1);
    const role = roleRows[0];
    if (!role) throw new ApiError("NOT_FOUND", "Role does not belong to this business.");

    // Check if already an active member
    const existingUser = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existingUser[0]) {
      const existingMem = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, pCtx.tenantId), eq(memberships.userId, existingUser[0].id)))
        .limit(1);
      if (existingMem[0]) {
        throw new ApiError("DUPLICATE_REVIEWED", "This user is already a member of this business.");
      }
    }

    const rawToken = randomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + (input.expiresInDays ?? 7) * 86_400_000);

    const inserted = await db.transaction(async (tx) => {
      const [inv] = await tx
        .insert(staffInvitations)
        .values({
          tenantId: pCtx.tenantId,
          email,
          roleId: role.id,
          tokenHash,
          status: "pending",
          expiresAt,
          createdBy: pCtx.userId,
        })
        .returning({ id: staffInvitations.id, email: staffInvitations.email, expiresAt: staffInvitations.expiresAt });

      // Never store raw token in audit logs
      await writeAudit(tx, {
        tenantId: pCtx.tenantId,
        actorUserId: pCtx.userId,
        actorName: pCtx.userName,
        actorType: "platform",
        action: "platform.tenant.staff.invited",
        entityType: "staff_invitation",
        entityId: inv.id,
        summary: `Invitation created for ${email} as ${role.name}`,
        metadata: { email, roleId: role.id, roleCode: role.code, expiresAt: expiresAt.toISOString() },
      });

      return inv;
    });

    const invitePath = `/invite/${rawToken}`;
    return ok(
      {
        id: inserted.id,
        email: inserted.email,
        roleName: role.name,
        expiresAt: inserted.expiresAt.toISOString(),
        invitePath,
        note: "Email delivery is not configured in this release. Share this single-use link securely with the staff member.",
      },
      201,
    );
  });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  return route("platform.tenant.invitations.cancel", async () => {
    assertSameOrigin(req);
    const { tenantId } = await ctx.params;
    const pCtx = await requirePlatformTenantContext(tenantId);
    requirePlatformTenantCapability(pCtx, "settings.staff.write");
    const input = await parseJson(req, cancelSchema);
    const invId = requireUuid(input.invitationId, "invitationId");

    await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: staffInvitations.id, email: staffInvitations.email, status: staffInvitations.status })
        .from(staffInvitations)
        .where(and(eq(staffInvitations.tenantId, pCtx.tenantId), eq(staffInvitations.id, invId)))
        .limit(1);
      const inv = rows[0];
      if (!inv) throw new ApiError("NOT_FOUND", "Invitation not found for this business.");
      if (inv.status !== "pending") {
        throw new ApiError("NOT_ALLOWED", "Only pending invitations can be cancelled.");
      }
      await tx
        .update(staffInvitations)
        .set({ status: "cancelled" })
        .where(and(eq(staffInvitations.tenantId, pCtx.tenantId), eq(staffInvitations.id, invId)));

      await writeAudit(tx, {
        tenantId: pCtx.tenantId,
        actorUserId: pCtx.userId,
        actorName: pCtx.userName,
        actorType: "platform",
        action: "platform.tenant.staff.invitation_cancelled",
        entityType: "staff_invitation",
        entityId: invId,
        summary: `Cancelled invitation for ${inv.email}`,
        metadata: { email: inv.email },
      });
    });

    return ok({ cancelled: true });
  });
}

export const dynamic = "force-dynamic";

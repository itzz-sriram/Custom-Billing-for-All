import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { memberships, rolePermissions, roles, users } from "@/db/schema";
import { ALL_PERMISSIONS, PLANS, type PlanCode } from "@/lib/features";
import { ApiError } from "@/lib/errors";
import { requirePlatformTenantCapability, type PlatformTenantContext } from "@/lib/server/platform-context";
import { normalizeEmail } from "@/lib/services/tenancy";
import { writeAudit } from "@/lib/services/core";

const VALID_PERMISSIONS = new Set<string>(ALL_PERMISSIONS);

/** Add an existing user account to the selected tenant workspace. Never grants platform admin privileges. */
export async function addExistingStaffAsPlatform(
  ctx: PlatformTenantContext,
  input: { email: string; roleId: string; reason?: string },
): Promise<{ membershipId: string }> {
  requirePlatformTenantCapability(ctx, "settings.staff.write");
  const email = normalizeEmail(input.email);

  return db.transaction(async (tx) => {
    const userRows = await tx
      .select({ id: users.id, name: users.name, email: users.email, disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    const targetUser = userRows[0];
    if (!targetUser) {
      throw new ApiError("NOT_FOUND", "No user account exists with this email address.");
    }
    if (targetUser.disabledAt) {
      throw new ApiError("ACCOUNT_DISABLED", "This user account is disabled globally and cannot be added.");
    }

    const roleRows = await tx
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(roles)
      .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, input.roleId)))
      .limit(1);
    const role = roleRows[0];
    if (!role) {
      throw new ApiError("NOT_FOUND", "Role does not belong to this business.");
    }

    const existing = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, targetUser.id)))
      .limit(1);
    if (existing[0]) {
      throw new ApiError("DUPLICATE_REVIEWED", "This user is already a member of this business.");
    }

    const countRes = await tx.execute(sql`
      select count(*)::int as cnt from memberships where tenant_id = ${ctx.tenantId} and status = 'active'
    `);
    const activeCount = (countRes.rows as { cnt: number }[])[0]?.cnt ?? 0;
    const plan = PLANS[(ctx.planCode as PlanCode) in PLANS ? (ctx.planCode as PlanCode) : "starter"];
    if (activeCount >= plan.limits.staff) {
      throw new ApiError("LIMIT_REACHED", `The ${plan.name} plan allows up to ${plan.limits.staff} active staff members.`, {
        limit: plan.limits.staff,
        plan: plan.name,
      });
    }

    const inserted = await tx
      .insert(memberships)
      .values({
        tenantId: ctx.tenantId,
        userId: targetUser.id,
        roleId: role.id,
        status: "active",
      })
      .returning({ id: memberships.id });

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.staff.added",
      entityType: "membership",
      entityId: inserted[0].id,
      summary: `Added ${targetUser.name} (${targetUser.email}) as ${role.name}`,
      metadata: {
        membershipId: inserted[0].id,
        email: targetUser.email,
        roleId: role.id,
        roleCode: role.code,
        reason: input.reason ?? null,
      },
    });

    return { membershipId: inserted[0].id };
  });
}

/** Update a tenant staff membership's role or status. Protects the last active owner. */
export async function updateStaffMembershipAsPlatform(
  ctx: PlatformTenantContext,
  membershipId: string,
  input: { roleId?: string; status?: "active" | "disabled"; reason?: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.staff.write");

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: memberships.id,
        userId: memberships.userId,
        roleId: memberships.roleId,
        status: memberships.status,
        roleCode: roles.code,
        roleName: roles.name,
        userName: users.name,
        userEmail: users.email,
      })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.id, membershipId)))
      .limit(1)
      .for("update");
    const member = rows[0];
    if (!member) throw new ApiError("NOT_FOUND", "Staff membership not found for this business.");

    let nextRoleId = member.roleId;
    let nextRoleCode = member.roleCode;
    let nextRoleName = member.roleName;
    if (input.roleId && input.roleId !== member.roleId) {
      const targetRole = await tx
        .select({ id: roles.id, code: roles.code, name: roles.name })
        .from(roles)
        .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, input.roleId)))
        .limit(1);
      if (!targetRole[0]) throw new ApiError("NOT_FOUND", "Selected role does not belong to this business.");
      nextRoleId = targetRole[0].id;
      nextRoleCode = targetRole[0].code;
      nextRoleName = targetRole[0].name;
    }

    const nextStatus = input.status ?? member.status;

    // Protect the last active owner from demotion or deactivation
    const wasActiveOwner = member.roleCode === "owner" && member.status === "active";
    const staysActiveOwner = nextRoleCode === "owner" && nextStatus === "active";
    if (wasActiveOwner && !staysActiveOwner) {
      const ownerRes = await tx.execute(sql`
        select count(*)::int as cnt
        from memberships m
        join roles r on r.id = m.role_id
        where m.tenant_id = ${ctx.tenantId} and m.status = 'active' and r.code = 'owner'
      `);
      const ownerCount = (ownerRes.rows as { cnt: number }[])[0]?.cnt ?? 0;
      if (ownerCount <= 1) {
        throw new ApiError("NOT_ALLOWED", "Cannot remove or demote the last active owner of this business.");
      }
    }

    if (nextRoleId === member.roleId && nextStatus === member.status) return;

    await tx
      .update(memberships)
      .set({ roleId: nextRoleId, status: nextStatus })
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.id, member.id)));

    const action =
      nextStatus !== member.status
        ? nextStatus === "disabled"
          ? "platform.tenant.staff.deactivated"
          : "platform.tenant.staff.reactivated"
        : "platform.tenant.staff.role_changed";

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action,
      entityType: "membership",
      entityId: member.id,
      summary: `Updated ${member.userName}: ${member.roleName} (${member.status}) → ${nextRoleName} (${nextStatus})`,
      metadata: {
        membershipId: member.id,
        previousValues: { roleCode: member.roleCode, status: member.status },
        newValues: { roleCode: nextRoleCode, status: nextStatus },
        reason: input.reason ?? null,
      },
    });
  });
}

/** Update allowed permissions for a tenant-scoped role. Owner role remains locked with full permissions. */
export async function updateRolePermissionsAsPlatform(
  ctx: PlatformTenantContext,
  roleId: string,
  input: { permissions: string[]; reason?: string },
): Promise<void> {
  requirePlatformTenantCapability(ctx, "settings.staff.write");
  const filtered = Array.from(new Set(input.permissions)).filter((p) => VALID_PERMISSIONS.has(p));

  await db.transaction(async (tx) => {
    const roleRows = await tx
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(roles)
      .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, roleId)))
      .limit(1);
    const role = roleRows[0];
    if (!role) throw new ApiError("NOT_FOUND", "Role not found for this business.");
    if (role.code === "owner") {
      throw new ApiError("NOT_ALLOWED", "The Owner role permissions are locked and cannot be restricted.");
    }

    const prevRows = await tx
      .select({ permission: rolePermissions.permission })
      .from(rolePermissions)
      .where(and(eq(rolePermissions.tenantId, ctx.tenantId), eq(rolePermissions.roleId, role.id), eq(rolePermissions.effect, "allow")));
    const prevPerms = prevRows.map((p) => p.permission);

    await tx
      .delete(rolePermissions)
      .where(and(eq(rolePermissions.tenantId, ctx.tenantId), eq(rolePermissions.roleId, role.id)));

    if (filtered.length > 0) {
      await tx.insert(rolePermissions).values(
        filtered.map((permission) => ({
          tenantId: ctx.tenantId,
          roleId: role.id,
          permission,
          effect: "allow",
        })),
      );
    }

    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.role.updated",
      entityType: "role",
      entityId: role.id,
      summary: `Updated permissions for role '${role.name}' (${filtered.length} permissions)`,
      metadata: {
        roleId: role.id,
        roleCode: role.code,
        previousCount: prevPerms.length,
        newCount: filtered.length,
        reason: input.reason ?? null,
      },
    });
  });
}

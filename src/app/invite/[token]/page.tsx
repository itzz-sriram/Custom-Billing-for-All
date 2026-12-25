import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { roles, staffInvitations, tenants } from "@/db/schema";
import { sha256Hex } from "@/lib/hash";
import { getSessionUser } from "@/lib/server/auth";
import AuthLayout from "@/components/auth/AuthLayout";
import AcceptInviteClient from "@/components/auth/AcceptInviteClient";
import { Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getSessionUser();
  const rows = await db
    .select({
      email: staffInvitations.email,
      status: staffInvitations.status,
      isExpired: sql<boolean>`${staffInvitations.expiresAt} < now()`,
      tenantName: tenants.name,
      roleName: roles.name,
    })
    .from(staffInvitations)
    .innerJoin(tenants, eq(tenants.id, staffInvitations.tenantId))
    .innerJoin(roles, eq(roles.id, staffInvitations.roleId))
    .where(eq(staffInvitations.tokenHash, sha256Hex(token)))
    .limit(1);

  const inv = rows[0];
  const expired = inv ? Boolean(inv.isExpired) : true;

  return (
    <AuthLayout title="Team invitation" subtitle="Join a business workspace on Universal Billing.">
      {!inv ? (
        <div className="space-y-4">
          <Notice tone="error">This invitation link is not valid.</Notice>
          <Link href="/login" className="btn btn-outline w-full">Go to sign in</Link>
        </div>
      ) : inv.status !== "pending" || expired ? (
        <div className="space-y-4">
          <Notice tone="warn">
            {expired ? "This invitation has expired." : `This invitation has already been ${inv.status}.`}
          </Notice>
          <Link href="/login" className="btn btn-outline w-full">Go to sign in</Link>
        </div>
      ) : (
        <AcceptInviteClient
          token={token}
          email={inv.email}
          tenantName={inv.tenantName}
          roleName={inv.roleName}
          signedInEmail={user?.email ?? null}
        />
      )}
    </AuthLayout>
  );
}
